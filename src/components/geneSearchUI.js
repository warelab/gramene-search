import React, { useState, useRef, useEffect } from 'react'
import { connect } from 'redux-bundler-react'
import { Navbar, Nav, NavDropdown, Container, OverlayTrigger, Popover} from 'react-bootstrap'
import Switch from 'react-switch'
import { BsGearFill,BsTrash,BsChevronDown,BsChevronRight } from 'react-icons/bs'
import GeneList from './results/GeneList'
import TaxDist from './results/TaxDist'
import HelpDemo from './results/HelpDemo'
import GeneAttribs from './results/GeneAttribs'
import TaxonomyModal from './TaxonomyModal'
import Expression from './results/Expression'
import UserGeneLists from './results/UserGeneLists'
import ExporterView from './exporter/ExporterView'
import ExprVizView from './exprViz/ExprVizView'
import AttrTableView from './attrTable/AttrTableView'
import OntologyEnrichment from './results/OntologyEnrichment'
import TaxDistTbrowse from './results/TaxDistTbrowse'
import Facets from './facets/FacetCounts'
import GenomicIntervalForm from './GenomicIntervalForm'
import FilterTree from './FilterTree'
import Auth from './Auth'
import './styles.css';

const CollapsibleSection = ({ title, defaultOpen = true, extra, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="sidebar-section">
      <div className="sidebar-section-header" onClick={() => setOpen(!open)}>
        <b>{title}</b>
        <span className="sidebar-section-actions">
          {extra}
          <span className="sidebar-section-toggle">
            {open ? <BsChevronDown/> : <BsChevronRight/>}
          </span>
        </span>
      </div>
      {open && <div className="sidebar-section-body">{children}</div>}
    </div>
  );
};

const inventory = {
  help: HelpDemo,
  list: GeneList,
  taxonomy: TaxDist,
  taxTree: TaxDistTbrowse,
  attribs: GeneAttribs,
  expression: Expression,
  exprViz: ExprVizView,
  attrTable: AttrTableView,
  ontologyEnrichment: OntologyEnrichment,
  userLists: UserGeneLists,
  export: ExporterView
};

const StatusCmp = props => {
  let content = props.grameneFiltersStatus;
  // if (props.grameneFiltersStatus === 'init') {
  //   props.doClearGrameneFilters();
  // }
  if (props.grameneFiltersStatus === 'ready') {
    let tally = <span>Ready</span>;
    if (props.grameneSearch) {
      let genes = props.grameneSearch.response.numFound;
      let genomes = props.grameneSearch.facet_counts.facet_fields.taxon_id.length / 2;
      tally = <span><b>{genes}</b> genes in <b>{genomes}</b> genomes</span>;
    }
    const popover = (
      <Popover>
        <Popover.Header as="h3">Genomes Filter</Popover.Header>
        <Popover.Body>Searching {props.activeGenomeCount} genomes</Popover.Body>
      </Popover>
    );

    content = <span>
      {tally}
      <OverlayTrigger placement="auto" overlay={popover}>
        <span style={{float:'right', cursor:'pointer'}} onClick={props.doShowGrameneGenomes}><BsGearFill/></span>
      </OverlayTrigger>
      <TaxonomyModal/>
    </span>;
  }
  return <div style={{padding:'5px', color:'cornsilk', fontSize:'small'}}>{content}</div>
};

const Status = connect(
  'selectGrameneSearch',
  'selectGrameneFiltersStatus',
  'selectActiveGenomeCount',
  'doShowGrameneGenomes',
  'doClearGrameneFilters',
  StatusCmp
);

const FiltersCmp = props => {
  const actions = {
    negate: props.doNegateGrameneFilter,
    deleteNode: props.doDeleteGrameneFilter,
    changeOperation: props.doChangeGrameneFilterOperation,
    expand: props.doExpandGrameneFilter,
    removeExpansion: props.doRemoveGrameneExpansion,
    selectTarget: props.doMoveOrCopyGrameneFilter,
    markTargets: props.doMarkGrameneFilterTargets,
    unmarkTargets: props.doUnmarkGrameneFilterTargets,
    toggleMenu: props.doToggleGrameneFilterMenu,
    editNode: props.doEditGrameneFilter,
    hideMarks: props.doHideGrameneFilterMarks,
    // Carried alongside the actions so every nested filter can reach them without
    // threading two more props through the recursion.
    grameneMaps: props.grameneMaps,
    targetTaxonId: props.targetTaxonId
  };
  const intervalForm = (
    <GenomicIntervalForm grameneMaps={props.grameneMaps}
                         targetTaxonId={props.targetTaxonId}
                         onAdd={props.doAddGrameneInterval}/>
  );
  const containerClass = props.configuration.id === 'sorghum' ? 'sorghumbase-filter-container': 'gramene-filter-container';
  if (props.grameneFilters.rightIdx > 1) {
    return <div className={containerClass}>
      <CollapsibleSection title="Filters"
        extra={<span style={{cursor:'pointer', marginRight:'0.5rem'}} onClick={(e)=>{e.stopPropagation(); props.doClearGrameneFilters()}}><BsTrash/></span>}>
        <FilterTree root={props.grameneFilters} actions={actions}/>
        {intervalForm}
      </CollapsibleSection>
    </div>
  }
  else {
    return <div className={containerClass}>
      <CollapsibleSection title="Filters">
        {/* FilterTree draws the "No filters defined" line itself. */}
        <FilterTree root={props.grameneFilters} actions={actions}/>
        {intervalForm}
      </CollapsibleSection>
    </div>
  }
};

const Filters = connect(
  'selectGrameneFilters',
  'selectConfiguration',
  'doNegateGrameneFilter',
  'doDeleteGrameneFilter',
  'doChangeGrameneFilterOperation',
  'doExpandGrameneFilter',
  'doRemoveGrameneExpansion',
  'doMoveOrCopyGrameneFilter',
  'doMarkGrameneFilterTargets',
  'doUnmarkGrameneFilterTargets',
  'doToggleGrameneFilterMenu',
  'selectGrameneMaps',
  'selectTargetTaxonId',
  'doAddGrameneInterval',
  'doEditGrameneFilter',
  'doHideGrameneFilterMarks',
  'doClearGrameneFilters',
  FiltersCmp
);

const ResultsCmp = props => {
  let activeViews = props.grameneViews.options;
  return props.grameneFilters.rightIdx > 0 ? (
    <div>
      {activeViews.map((v,idx) => {
        let p = Object.assign({}, props);
        const divRef = useRef(null);
        useEffect(() => {
          if (v.shouldScroll) {
            const el = divRef.current;
            if (el) {
              // Scroll ONLY the results' own scroll container to this view. The
              // sidebar and results scroll independently in the sorghumbase app
              // shell, and el.scrollIntoView can walk every scrollable ancestor
              // (nudging the sidebar too), so instead find the results pane and
              // scroll just that. Fall back to the window when the results
              // aren't in a dedicated scroll pane (other layouts / mobile).
              let pane = el.parentElement;
              while (pane) {
                const oy = window.getComputedStyle(pane).overflowY;
                if ((oy === 'auto' || oy === 'scroll') && pane.scrollHeight > pane.clientHeight) break;
                pane = pane.parentElement;
              }
              if (pane) {
                const top = el.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop;
                pane.scrollTo({ top, behavior: 'smooth' });
              } else {
                window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY, behavior: 'smooth' });
              }
            }
            props.doCancelShouldScroll();
          }
        }, [v.shouldScroll]);
        return (
          // data-tour-view lets a host app address one view's section of the
          // results column without relying on its position or header text —
          // e.g. to anchor a product tour, or mount extra content into a view.
          <div key={idx} ref={divRef} data-tour-view={v.id}>
            {/* The home view is the host's own content, passed as the `home`
                prop of <Results>. It has no header bar. */}
            {v.show === 'on' && v.id !== 'home' && <div style={{borderTopWidth:'medium'}} className='gramene-view-header'>{v.name}</div>}
            {v.show === 'on' && (v.id === 'home' ? (props.home || null) : React.createElement(inventory[v.id], p))}
          </div>
        )
      })}
    </div>
  ) : null;
};

const Results = connect(
  'selectGrameneFilters',
  'selectGrameneViews',
  'doCancelShouldScroll',
  ResultsCmp
);

const ViewsCmp = props => (
  <div className={'gramene-view-container'}>
    <CollapsibleSection title="Views">
      {props.grameneViews.options.filter(view => view.show !== 'disabled').map((view,idx) => (
        <div style={{textWrap:'nowrap'}} key={idx}>
          <Switch onChange={()=>props.doToggleGrameneView(view.id)} checked={view.show === 'on'}
                  height={18}
                  width={30}
                  handleDiameter={16}
                  checkedIcon={false}
                  uncheckedIcon={false}
          />
          <span className={`gramene-view-span-${view.show}`} onClick={(e) => {
            props.dontToggleGrameneView(view.id)
          }}>{view.name}</span>
        </div>
      ))}
    </CollapsibleSection>
  </div>
);

const Views = connect(
  'selectGrameneViews',
  'doToggleGrameneView',
  'dontToggleGrameneView',
  ViewsCmp
);

export {Status, Filters, Facets, Results, Views, Auth};
