import React from 'react'
import {connect} from "redux-bundler-react";
import FlatToNested from 'flat-to-nested';
import {Explore, Links} from "./generic";
// Subpath import avoids gramene-trees-client/index.js, whose require chain
// fires a /swagger fetch at module load (see comment in bundles/api.js).
import taxonomy from "gramene-trees-client/src/taxonomy";
import TreeMenu from "react-simple-tree-menu";
import '../../../../node_modules/react-simple-tree-menu/dist/main.css';

import {Spinner} from "react-bootstrap";
import _ from 'lodash'
import "./tree-view.css"
import ReactomeDiagram from "./ReactomeDiagram";

// Plant Reactome instance the diagram layout files are read from. The diagram
// itself is drawn locally by ReactomeDiagram (no GWT DiagramJs widget).
const reactomeURL = process.env.PLANT_REACTOME_URL || "https://plantreactome.gramene.org";

class Pathways extends React.Component {
  constructor(props) {
    super(props);
    this.taxonomy = taxonomy.tree(Object.values(props.grameneTaxonomy))
    this.gene = props.geneDocs[props.searchResult.id];
    this.state = {
      treeVisible: true,
      height: 500,
      // stable ids to try for the diagram: the pathway, then its ancestors
      // (a subpathway without a diagram of its own is shown in its parent's)
      diagramIds: [],
      currentReactionId: null,
    };
  }

  startResize(e) {
    e.preventDefault();
    const startY = e.clientY;
    const startHeight = this.state.height;

    const onMouseMove = (moveEvent) => {
      const newHeight = Math.max(200, startHeight + (moveEvent.clientY - startY));
      this.setState({ height: newHeight });
    };

    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  }

  toggleTree() {
    this.setState({ treeVisible: !this.state.treeVisible });
  }

  stableId(dbId) {
    if (dbId === undefined || dbId === null) return null;
    let prefix = this.taxonomy.indices.id[this.gene.taxon_id].model.reactomePrefix || 'OSA';
    return `R-${prefix}-${dbId}`;
  }

  // pathwayIds: the pathway's stable id followed by its ancestors' (nearest first)
  loadDiagram(pathwayIds, reactionId) {
    this.setState({
      diagramIds: pathwayIds.filter(Boolean),
      currentReactionId: reactionId || null,
    });
  }

  // react-simple-tree-menu keys are slash-joined dbId paths from the root.
  stableIdsFromKey(key) {
    return String(key).split('/').filter(Boolean).reverse().map(id => this.stableId(id));
  }

  componentDidMount() {
    // If pathway docs are already cached, build the hierarchy now so the
    // initial render selects a default node (componentDidUpdate would
    // otherwise never run if no redux change follows the mount).
    if (!this.state.hierarchy && !this.state.hierarchyEmpty && this.pathwayIds) {
      const haveDocs = this.pathwayIds.filter(id => this.props.gramenePathways.hasOwnProperty(id));
      if (haveDocs.length === this.pathwayIds.length) {
        const docs = this.pathwayIds.map(id => this.props.gramenePathways[id]);
        this.getHierarchy(this.makeTaxonSpecific(docs, this.gene.taxon_id));
      }
    }
  }

  componentDidUpdate(prevProps, prevState) {
    if (this.state.hierarchy && !this.state.selectedNode) {
      let node = this.state.hierarchy[0];
      let path = [0];
      while (node.nodes) {
        path.push(0);
        node = node.nodes[0];
      }
      this.loadNodes(path);
    }
    if (!this.state.hierarchy && !this.state.hierarchyEmpty && this.pathwayIds) {
      const haveDocs = this.pathwayIds.filter(id => this.props.gramenePathways.hasOwnProperty(id));
      if (haveDocs.length === this.pathwayIds.length) {
        const docs = this.pathwayIds.map(id => this.props.gramenePathways[id]);
        this.getHierarchy(this.makeTaxonSpecific(docs, this.gene.taxon_id));
      }
    }
  }

  componentWillMount() {
    const pathways = this.gene.annotations.pathways;
    if (!pathways) {
      throw new Error("No pathway annotation present for " + this.gene._id);
    }
    this.pathwayIds = _.clone(pathways.ancestors);
    pathways.entries.forEach(reaction => {
      const [, , id] = reaction.id.split('-');
      this.pathwayIds.push(+id);
    });
    this.props.doRequestGramenePathways(this.pathwayIds);
    this.geneReactionIds = pathways.entries.map(r => r.id);
  }

  makeTaxonSpecific(docs, taxon_id) {
    // Each pathway doc may carry lineage under lineage_<taxon_id> or
    // lineage_<floor(taxon_id/1000)>. Resolve per-doc rather than inferring
    // from docs[0] — when docs is heterogeneous (some species-specific, some
    // generic), inferring from the first entry leaves the rest with undefined
    // lineage and crashes getHierarchy.
    const primaryField = 'lineage_' + taxon_id;
    const fallbackField = 'lineage_' + Math.floor(taxon_id / 1000);
    return docs.map(doc => {
      let tsDoc = _.pick(doc, ['_id', 'name', 'type']);
      tsDoc.lineage = doc[primaryField] || doc[fallbackField];
      return tsDoc;
    });
  }

  getHierarchy(docs) {
    const pathways = _.keyBy(docs, '_id');
    const nodes = [];
    this.pathwayIds.forEach(pwyId => {
      if (pathways[pwyId]) {
        const pwy = pathways[pwyId];
        if (!pwy.lineage) return; // no lineage for this species — skip
        pwy.lineage.forEach(line => {
          const parentOffset = line.length - 2;
          nodes.push({
            id: pwyId,
            key: pwyId,
            label: pwy.name,
            type: pwy.type,
            checkbox: false,
            selected: false,
            parent: parentOffset >= 0 ? line[parentOffset] : undefined,
          });
        });
      }
    });
    const nested = new FlatToNested({ children: 'nodes' }).convert(nodes);
    // An empty node list, or lineages whose top ancestor isn't itself one of
    // the gene's pathways, make flat-to-nested return a root with no id. Walking
    // that root would ask Plant Reactome for `R-<prefix>-undefined`, so treat it
    // as "nothing to show" instead.
    if (nested.id === undefined && !nested.nodes) {
      this.setState({ hierarchy: undefined, hierarchyEmpty: true, selectedNode: undefined });
      return;
    }
    this.setState({ hierarchy: [nested], hierarchyEmpty: false, selectedNode: undefined });
  }

  possiblyLoadNodes(node) {
    if (!node.selected) {
      let selectedNode = this.state.selectedNode;
      if (selectedNode) selectedNode.selected = false;
      node.selected = true;
      selectedNode = node;
      if (node.type === "Pathway") {
        this.loadDiagram(node.key ? this.stableIdsFromKey(node.key) : [this.stableId(node.id)]);
      } else {
        const reaction = this.stableId(node.id);
        // node.parent is a slash-delimited ancestor path supplied by
        // react-simple-tree-menu; for a root-level Reaction with no parent
        // pathway in the tree, fall back to loading the reaction directly
        // rather than crashing on undefined.split.
        const parentKey = typeof node.parent === 'string' ? node.parent.split("/").pop() : null;
        if (parentKey) {
          this.loadDiagram(this.stableIdsFromKey(node.parent), reaction);
        } else {
          this.loadDiagram([reaction]);
        }
      }
      this.setState({ selectedNode });
    }
  }

  loadNodes(nodes) {
    let hierarchy = this.state.hierarchy;
    let selectedNode = this.state.selectedNode;
    let offset = nodes.shift();
    let nodeRef = hierarchy[offset];
    let lineage = [nodeRef];
    while (nodeRef.nodes) {
      nodeRef = nodeRef.nodes[0];
      lineage.unshift(nodeRef);
    }
    if (lineage[0].id !== undefined && lineage[0].id !== 2894885) {
      let pathway = lineage.map(n => this.stableId(n.id));
      let reaction = undefined;
      if (lineage[0].type === "Reaction") {
        reaction = pathway.shift();
      }
      if (lineage[0].selected) {
        selectedNode = undefined;
        lineage[0].selected = false;
        this.loadDiagram(pathway);
      } else {
        if (selectedNode) selectedNode.selected = false;
        selectedNode = lineage[0];
        lineage[0].selected = true;
        if (reaction) this.loadDiagram(pathway, reaction);
        else this.loadDiagram(pathway);
      }
      this.setState({ hierarchy, selectedNode });
    }
  }

  renderHierarchy() {
    if (this.state.hierarchy) {
      const path = [];
      const allPaths = [];
      let nodes = this.state.hierarchy;
      while (nodes) {
        path.push(nodes[0].key);
        allPaths.push(path.join('/'));
        nodes = nodes[0].nodes ? nodes[0].nodes : undefined;
      }
      return <TreeMenu
        data={this.state.hierarchy}
        hasSearch={false}
        onClickItem={(item) => this.possiblyLoadNodes(item)}
        initialActiveKey={path.join('/')}
        initialOpenNodes={allPaths}
      />;
    }
    if (this.state.hierarchyEmpty) {
      return <div className="pathways-tree-empty">
        No pathway hierarchy is available for {this.gene.system_name || 'this genome'}.
      </div>;
    }
    return <Spinner/>;
  }

  // Identifier lists the diagram's analysis overlay can start from.
  overlayPresets() {
    if (!this._overlayPresets) {
      const MAX = 5000;
      this._overlayPresets = [
        {
          label: 'Genes in current search (this species)',
          load: () => {
            const api = this.props.grameneAPI;
            const q = this.props.grameneFiltersQueryString;
            return fetch(`${api}/search?q=${q}&fq=taxon_id:${this.gene.taxon_id}&fl=id&rows=${MAX}`)
              .then(r => r.json())
              .then(json => ((json && json.response && json.response.docs) || []).map(d => [d.id]));
          },
        },
        {
          label: 'This gene',
          load: () => Promise.resolve([[this.gene._id]]),
        },
      ];
    }
    return this._overlayPresets;
  }

  // Shown in place of the diagram when Plant Reactome can't supply one.
  renderDiagramFallback() {
    const entries = (this.gene.annotations.pathways && this.gene.annotations.pathways.entries) || [];
    if (!entries.length) return null;
    return <div>
      {this.gene.name || this.gene._id} takes part in:
      <ul>
        {entries.map(e => <li key={e.id}>
          <a href={`${reactomeURL}/content/detail/${e.id}`} target="_blank" rel="noopener noreferrer">{e.name}</a>
          {' '}<small className="text-muted">{e.id}</small>
        </li>)}
      </ul>
    </div>;
  }

  updateQuery() {
    this.props.doAcceptGrameneSuggestion({
      category: 'Plant Reactome',
      fq_field: 'pathways__ancestors',
      fq_value: this.state.selectedNode.id,
      name: this.state.selectedNode.label,
    });
  }

  render() {
    let reactomeLink, searchFilter;
    if (this.state.selectedNode) {
      const xrefLUT = _.keyBy(this.gene.xrefs, 'db');
      const links = [
        { name: 'Plant Reactome ' + this.state.selectedNode.type, url: `${reactomeURL}/content/detail/${this.stableId(this.state.selectedNode.id)}` }
      ];
      if (xrefLUT.hasOwnProperty('notGramene_Plant_Reactome')) {
        links.push({ name: 'Plant Reactome Gene', url: `${reactomeURL}/content/detail/${xrefLUT.notGramene_Plant_Reactome.ids[0]}` });
      }
      reactomeLink = <Links key="links" links={links}/>;
      const filters = [
        {
          name: `All genes in this ${this.state.selectedNode.type}`,
          handleClick: () => this.updateQuery(),
        },
      ];
      searchFilter = <Explore key="explore" explorations={filters}/>;
    }
    return (
      <div className="pathways-container">
        <div className="pathways-layout" style={{ height: this.state.height }}>
          <button
            className="pathways-tree-toggle"
            onClick={() => this.toggleTree()}
            title={this.state.treeVisible ? 'Hide pathway hierarchy' : 'Show pathway hierarchy'}
          >
            {this.state.treeVisible ? '◀' : '▶'}
          </button>
          {this.state.treeVisible && (
            <div className="pathways-tree-panel">
              {this.renderHierarchy()}
            </div>
          )}
          <div className="pathways-diagram-panel">
            <ReactomeDiagram
              baseURL={reactomeURL}
              diagramIds={this.state.diagramIds}
              selectedId={this.state.currentReactionId}
              flagTerms={[this.gene._id]}
              geneReactions={this.geneReactionIds}
              overlayPresets={this.overlayPresets()}
              fallback={this.renderDiagramFallback()}
            />
          </div>
        </div>
        <div
          className="pathways-resize-handle"
          onMouseDown={(e) => this.startResize(e)}
          title="Drag to resize"
        />
        {searchFilter}
        {reactomeLink}
      </div>
    );
  }
}

export default connect(
  'selectGrameneAPI',
  'selectGrameneFiltersQueryString',
  'selectGrameneTaxonomy',
  'selectGramenePathways',
  'doRequestGramenePathways',
  'doAcceptGrameneSuggestion',
  Pathways
);
