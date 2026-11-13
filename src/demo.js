import './suppressDevWarnings'
import './static/style.css'
import React from 'react'
import { Provider, connect } from 'redux-bundler-react'
import { createRoot } from 'react-dom/client'
import { composeBundles, createCacheBundle } from "redux-bundler";
import { getConfiguredCache } from 'money-clip';
import { DebounceInput } from 'react-debounce-input'
import ReactGA from 'react-ga4'
import { Alert, Navbar, Nav, NavDropdown, Tab, Row, Col } from 'react-bootstrap'
import { Status, Filters, Facets, Results, Views, Auth } from './components/geneSearchUI';
import GrameneSuggestions from './components/suggestions';
import HelpModal from './components/HelpModal';
import bundles from './bundles';
import UIbundle from './bundles/UIbundle';
import {
  BrowserRouter as Router,
  Switch,
  Route,
  Link
} from "react-router-dom";
import Feedback from './components/Feedback';
import MDView from 'gramene-mdview';
import bootViewFromUrl from './utils/bootView';

// const subsite = 'main';
const subsite = process.env.SUBSITE;
// const subsite = 'grapevine';
// const subsite = 'sorghum';
// const subsite = 'rice';
// Scope the IndexedDB store to the subsite so caches from `npm run start-main`
// don't leak into `npm run start-sorghum` (and vice versa). money-clip uses
// the default keyval store when `name` is unset, which is shared across sites.
// A GRAMENE_DATA override (see the sorghum entry) gets its own store too, so a
// persisted studies list from another release is not reused.
const dataOverride = process.env.GRAMENE_DATA ? `_${process.env.GRAMENE_DATA}` : '';
const cache = getConfiguredCache({
  maxAge: 24 * 60 * 60 * 1000,
  version: 1,
  name: `gramene_cache_${subsite || 'default'}${dataOverride}`
});

const subsitelut = {
  main: 0,
  maize: 1,
  sorghum: 2,
  grapevine: 3,
  rice: 4
}
const panSites = [
  {
    id: 'main',
    name: 'Gramene Plants',
    url: 'https://www.gramene.org',
    ensemblURL: 'https://ensembl.gramene.org',
    ensemblSite: 'https://ensembl.gramene.org',
    ensemblRest: 'https://data.gramene.org/ensembl69',
    grameneData: 'https://data.gramene.org/v69',
    ga: 'G-ZTEQBFCRXZ',
    alertText: 'Main site',
    showViews: true,
    details: {
      sequences: true,
      VEP: false,
      location: true,
      expression: true,
      homology: true,
      pathways: true,
      pubs: true,
      xrefs: true
    },
    panSite : {
      oryza_sativa : {
        url: "https://oryza.gramene.org",
        name: "Gramene Oryza",
        svg: "./static/images/oryza_logo.svg"
      },
      zea_mays : {
        url: "https://maize-pangenome.gramene.org",
        name: "Gramene Maize",
        svg: "./static/images/maize_logo.svg"
      },
      vitis_vinifera : {
        url: "https://vitis.gramene.org",
        name: "Gramene Grapevine",
        svg: "./static/images/grapevine_logo.svg"
      },
      sorghum_bicolor : {
        url: "https://sorghumbase.org/genes",
        name: "SorghumBase",
        svg: "./static/images/sorghum_logo.svg"
      }
    }
  },
  {
    id: 'maize',
    name: 'Maize',
    url: 'https://maize-pangenome.gramene.org',
    ensemblURL: 'https://maize-pangenome-ensembl.gramene.org',
    ensemblSite: 'https://maize-pangenome-ensembl.gramene.org',
    ensemblRest: 'https://data.gramene.org/pansite-ensembl-108',
    grameneData: 'https://data.gramene.org/maize_v5',
    ga: "G-Y7ZYG1R8QT",
    showViews: true,
    noGRIN: true,
    not_downtime: 'The search interface will be undergoing maintenance on Tuesday, July 20 from 3:00 - 4:00 PM EDT',
    details: {
      sequences: true,
      VEP: true,
      location: true,
      expression: true,
      homology: true,
      pathways: true,
      pubs: true,
      xrefs: true
    },
    renderAlert: () => (
        <Alert variant='primary'>
          Hufford et. al., 2021. &nbsp;
          <a href='https://www.science.org/doi/abs/10.1126/science.abg5289' target='_blank'>
            <i>De novo</i> assembly, annotation, and comparative analysis of 26 diverse maize genomes.
          </a>&nbsp;Science, Vol 373, Issue 6555, pp. 655-662.
        </Alert>
    ),
    panSite : {
      sorghum_bicolor : {
        url: "https://sorghumbase.org/genes?idList=",
        name: "SorghumBase",
        svg: "./static/images/sorghum_logo.svg"
      },
      vitis_vinifera : {
        url: "https://vitis.gramene.org?idList=",
        name: "Gramene Grapevine",
        svg: "./static/images/grapevine_logo.svg"
      },
      oryza_sativa : {
        url: "https://oryza.gramene.org?idList=",
        name: "Gramene Oryza",
        svg: "./static/images/oryza_logo.svg"
      }
    }
  },
  {
    id: 'sorghum',
    name: 'Sorghumbase',
    url: 'https://www.sorghumbase.org',
    ensemblURL: 'https://ensembl.sorghumbase.org',
    ensemblSite: 'https://ensembl.sorghumbase.org',
    ensemblRest: 'https://data.gramene.org/pansite-ensembl-108',
    // GRAMENE_DATA=https://data.sorghumbase.org/sorghum_v11 runs the demo against
    // another release, e.g. one with the JGI expression studies (JGI-SB-1..4).
    grameneData: process.env.GRAMENE_DATA || 'https://data.sorghumbase.org/sorghum_v10b',
    // Expression tab heatmaps query this gramene-swagger /gxa/ instance, e.g.
    // ATLAS_URL=https://data.sorghumbase.org/sorghum_v11/gxa/ (unset: the auth_testing default).
    atlasUrl: process.env.ATLAS_URL,
    // EXPRESSION_API=https://data.gramene.org/v70 gives the gene Expression tab
    // its studies from another index, as Gramene Maize does on maize_v5.
    expressionApi: process.env.EXPRESSION_API,
    ga: 'G-L5KXDCCZ16',
    alertText: 'Click the search icon in the menu bar or type /',
    showViews: true,
    partialCompara: true,
    enable_tbrowse_expression_zone: true,
    // The tree-based taxonomic distribution (taxTree) replaces the legacy
    // canvas one (taxonomy) on SorghumBase: hide the old, default-on the new.
    // Mirrors sorghum-webapp/search_app/config.json.
    views: {
      taxonomy: 'hidden',
      taxTree: 'on',
      attrTable: 'off',
      attribs: 'hidden'
    },
    details: {
      sequences: true,
      // Primers tab (gramene-primers), shown only when PRIMERS_API points it at
      // a swagger that serves /primers, e.g. http://localhost:50111/sorghum_v11
      // (the default grameneData API does not serve /primers yet).
      primers: process.env.PRIMERS_API ? { apiBase: process.env.PRIMERS_API } : false,
      VEP: true,
      location: true,
      expression: true,
      homology: true,
      pathways: true,
      pubs: true,
      xrefs: true
    },
    panSite : {
      vitis_vinifera : {
        url: "https://vitis.gramene.org?idList=",
        name: "Gramene Grapevine",
        svg: "./static/images/grapevine_logo.svg"
      },
      oryza_sativa : {
        url: "https://oryza.gramene.org?idList=",
        name: "Gramene Oryza",
        svg: "./static/images/oryza_logo.svg"
      },
      zea_maysb73 : {
        url: "https://maize-pangenome.gramene.org?idList=",
        name: "Gramene Maize",
        svg: "./static/images/maize_logo.svg"
      }
    }
  },
  {
    id: 'grapevine',
    name: 'Grapevine',
    ga: 'G-ZTEQBFCRXZ',
    url: 'https://vitis.gramene.org',
    ensemblURL: 'https://vitis-ensembl.gramene.org',
    ensemblSite: 'https://vitis-ensembl.gramene.org/genome_browser/index.html',
    ensemblRest: 'https://data.gramene.org/pansite-ensembl',
    grameneData: 'https://data.gramene.org/grapevine_v4',
    curation: {
      url: 'http://curate.gramene.org/grapevine?gene=',
      taxa: {
        29760020: 1
      }
    },
    hideGenomes: {
      3702:'arabidopsis',
      4558:'sorghum'
    },
    alertText: 'Grapevine site',
    details: {
      sequences: true,
      VEP: false,
      location: true,
      expression: true,
      homology: true,
      pathways: true,
      pubs: true,
      xrefs: true
    },
    panSite : {
      sorghum_bicolor : {
        url: "https://sorghumbase.org/genes?idList=",
        name: "SorghumBase",
        svg: "./static/images/sorghum_logo.svg"
      },
      oryza_sativa : {
        url: "https://oryza.gramene.org?idList=",
        name: "Gramene Oryza",
        svg: "./static/images/oryza_logo.svg"
      },
      zea_maysb73 : {
        url: "https://maize-pangenome.gramene.org?idList=",
        name: "Gramene Maize",
        svg: "./static/images/maize_logo.svg"
      }
    }
  },
  {
    id: 'rice',
    name: 'Rice',
    ga: "G-ZTEQBFCRXZ",
    url: 'https://oryza.gramene.org',
    ensemblSite: 'https://oryza-ensembl.gramene.org',
    ensemblURL: 'https://oryza-ensembl.gramene.org',
    ensemblRest: 'https://data.gramene.org/pansite-ensembl-108',
    grameneData: 'https://data.gramene.org/oryza_v9',
    // Nipponbare's three annotation sets share a taxon; label each result's
    // species with its set until the API returns gene_build.
    geneBuilds: {oryza_sativa: 'IRGSP', oryza_sativamsu: 'MSU', oryza_sativacshl: 'CSHL'},
    alertText: 'Rice site',
    showViews: true,
    details: {
      sequences: true,
      VEP: true,
      location: true,
      expression: true,
      homology: true,
      pathways: true,
      pubs: true,
      xrefs: true
    },
    panSite : {
      sorghum_bicolor : {
        url: "https://sorghumbase.org/genes?idList=",
        name: "SorghumBase",
        svg: "./static/images/sorghum_logo.svg"
      },
      vitis_vinifera : {
        url: "https://vitis.gramene.org?idList=",
        name: "Gramene Grapevine",
        svg: "./static/images/grapevine_logo.svg"
      },
      zea_maysb73 : {
        url: "https://maize-pangenome.gramene.org?idList=",
        name: "Gramene Maize",
        svg: "./static/images/maize_logo.svg"
      }
    }
  }
];

// Firebase web config is loaded from FIREBASE_CONFIG_JSON in the build-time
// env (.env, never committed). If unset, the Auth panel mounts but stays
// inert. Attached to the sites that use gramene-auth.
const firebaseConfig = (() => {
  const raw = process.env.FIREBASE_CONFIG_JSON;
  if (!raw) return null;
  try { return JSON.parse(raw); }
  catch (e) { console.warn('FIREBASE_CONFIG_JSON is not valid JSON; Auth disabled.', e); return null; }
})();
if (firebaseConfig) {
  ['main', 'sorghum'].forEach(id => {
    const site = panSites[subsitelut[id]];
    if (site) site.firebaseConfig = firebaseConfig;
  });
}

const initialState = Object.assign({helpIsOn:false}, panSites[subsitelut[subsite]]);

const config = {
  name: 'config',
  getReducer: () => {
    return (state = initialState, {type, payload}) => {
      let newState;
      switch (type) {
        case 'GRAMENE_HELP_TOGGLED':
          newState = Object.assign({},state);
          newState.helpIsOn = !newState.helpIsOn;
          return newState;
        default:
          return state;
      }
    }
  },
  doToggleGrameneHelp: () => ({dispatch})  => {
    dispatch({type: 'GRAMENE_HELP_TOGGLED', payload: null})
  },
  selectGrameneAPI: state => state.config.grameneData,
  selectGrameneSwaggerURL: state => state.config.grameneSwagger || (state.config.grameneData + '/swagger'),
  selectEnsemblAPI: state => state.config.ensemblRest,
  selectCuration: state => state.config.curation,
  selectConfiguration: state => state.config
};

const getStore = composeBundles(
  ...bundles,
  UIbundle,
  config,
  createCacheBundle(cache.set)
);

const GeneSearchUI = (store) => (
  <Provider store={store}>
    <div className="row no-margin no-padding">
      <div className="col-12 col-md-2 no-padding">
        <Status/>
        <Filters/>
        <Facets/>
        <Views/>
      </div>
      <div className="col-12 col-md-10 no-padding">
        <Results/>
      </div>
    </div>
  </Provider>
);
const SearchViewsCmp = props => (
    <div className="no-margin no-padding search-views-layout">
      <div className={props.configuration.id === 'sorghum' ? 'sorghumbase-sidebar' : 'gramene-sidebar'}>
        <Status/>
        <Filters/>
        <Facets/>
        {props.configuration.showViews && <Views/>}
        <Auth/>
      </div>
      <div className="search-views-content">
        <Results/>
      </div>
    </div>
);
const SearchViews = connect(
  'selectConfiguration',
  SearchViewsCmp
);

const handleKey = (e, props) => {
  if (e.key === "Escape") {
    props.doClearSuggestions();
  }
  if (e.key === "Tab") {
    if (props.grameneSuggestionsReady) {
      e.preventDefault();
      document.getElementById('0-0').focus();
    }
  }
};

const SearchBarCmp = props =>
  <div>
    <DebounceInput
        minLength={0}
        debounceTimeout={300}
        onChange={e => props.doChangeSuggestionsQuery(e.target.value)}
        onKeyDown={e => handleKey(e, props)}
        // onKeyUp={e => handleKey(e.key,props)}
        className="form-control"
        value={props.suggestionsQuery || ''}
        placeholder="Search for genes, species, pathways, ontology terms, domains..."
        id="search-input"
        autoComplete="off"
        spellCheck="false"
    />
    <small><a onClick={props.doToggleGrameneHelp}>Need help searching?</a></small>
    <HelpModal/>
  </div>

const SearchBar = connect(
  'selectSuggestionsQuery',
  'doChangeSuggestionsQuery',
  'doClearSuggestions',
  'doToggleGrameneHelp',
  'selectGrameneSuggestionsReady',
  SearchBarCmp
);

const SuggestionsCmp = props => {
  if (props.suggestionsQuery) {
    const spinner = <img src="/static/images/dna_spinner.svg"/>;

    let genesStatus = props.grameneSuggestionsStatus === 'loading' ? spinner : props.grameneSuggestionsStatus;
    return (
      <div className="search-suggestions">
        <Tab.Container id="controlled-search-tabs" activeKey={'gramene'}>
          <Row>
            <Col>
              <Nav variant="tabs">
                <Nav.Item>
                  <Nav.Link eventKey="gramene">
                    <div className="suggestions-tab">Genes {genesStatus}</div>
                  </Nav.Link>
                </Nav.Item>
              </Nav>
            </Col>
          </Row>
          <Row>
            <Col>
              <Tab.Content>
                <Tab.Pane eventKey="gramene">
                  <GrameneSuggestions/>
                </Tab.Pane>
              </Tab.Content>
            </Col>
          </Row>
        </Tab.Container>
      </div>
    );
  }
  return null;
};

const Suggestions = connect(
  'selectSuggestionsQuery',
  'selectGrameneSuggestionsStatus',
  SuggestionsCmp
);

const SearchUI_ = (store) => (
  <Provider store={store}>
    <div>
      <SearchBar/>
      <Suggestions/>
    </div>
  </Provider>
);

const SearchMenu = props => (
  <div id="searchbar-parent" style={{maxWidth:'500px', width:'100%'}}>
    <div id="searchbar">
      {/*<Form inline>*/}
        <SearchBar/>
      {/*</Form>*/}
    </div>
  </div>
)

const News = props => (
  <MDView
    org='warelab'
    repo='release-notes'
    path={subsite}
    heading='News'
  />
)

const Genomes = props => (
    <MDView
        org='warelab'
        repo='release-notes'
        path={subsite+'-genomes'}
        heading='Genomes'
    />
)

const Guides = props => (
    <MDView
      org='warelab'
      repo='release-notes'
      path={subsite+'-guides'}
      heading='Guides'
    />
)

const demo = (store) => (
  <Provider store={store}>
    <Router>
      <div>
        <Navbar bg="light" expand="lg" sticky='top'>
          <Navbar.Brand href="/">
            <img
              src={`/static/images/${subsite}_logo.svg`}
              className="d-inline-block align-top gramene-navbar-logo"
              alt="Gene Search"
            />
          </Navbar.Brand>
          <Navbar.Toggle aria-controls="basic-navbar-nav" />
          <Navbar.Collapse id="basic-navbar-nav">
            <Nav className="me-auto">
              <Switch>
                <Route exact path="/" component={SearchMenu} />
                <Route>
                  <Link className="nav-link" to="/">Search</Link>
                </Route>
              </Switch>
              <Nav.Link href={initialState.ensemblSite}>
                <img style={{height:'25px', verticalAlign:'bottom'}}
                     src={`/static/images/e_bang.png`}/>Genome browser</Nav.Link>
              <Link className="nav-link" to="/news">
              News
              </Link>
              {/*<Link className="nav-link" to="/genomes">*/}
              {/*  Genomes*/}
              {/*</Link>*/}
              <Link className="nav-link" to="/guides">
                Guides
              </Link>
              <Link className="nav-link" to={location => ({
                pathname: '/feedback',
                state: { search: document.location.href }
              })}>Feedback</Link>
              <NavDropdown id={"gramene-sites"} title={"Gramene Sites"}>
                {panSites.filter(site => site.id !== subsite).map((site,idx) =>
                    <NavDropdown.Item key={idx} href={site.url}>{site.name}</NavDropdown.Item>
                )}
              </NavDropdown>
            </Nav>
          </Navbar.Collapse>
        </Navbar>
        <Route exact path="/" component={Suggestions} />
        <Switch>
          <Route path="/feedback" component={Feedback} />
          <Route path="/news" component={News} />
          {/*<Route path="/genomes" component={Genomes} />*/}
          <Route path="/guides" component={Guides} />
          <Route path="/" component={SearchViews} />
        </Switch>
      </div>
    </Router>
  </Provider>
)

cache.getAll().then(initialData => {
  if (initialData) {
    if (initialData.hasOwnProperty('searchUI')) initialData.searchUI.suggestions_query="";
    console.log('starting with locally cached data:', initialData)
  }
  const store = getStore(initialData);
  window.store = store;
  const config = store.selectConfiguration();
  ReactGA.initialize(config.ga);
  // If the URL has ?view=<hash>, hydrate the snapshot before the user
  // interacts. Errors are non-fatal (see utils/bootView.js).
  bootViewFromUrl(store);
  if (initialData.hasOwnProperty('grameneMaps')) {
    // check for hidden genomes
    let notHidden = {};
    let haveHidden = false;
    Object.values(initialData.grameneMaps.data).forEach(m => {
      if (m.hidden) {
        haveHidden=true;
      }
      else {
        notHidden[m.taxon_id]=true;
      }
    })
    if (haveHidden) {
      store.doInitializeGrameneGenomes(notHidden)
    }
  }
  let element = document.getElementById('demo');
  element && createRoot(element).render(demo(store));

  // let element = document.getElementById('searchbar');
  // element && render(SearchUI(store), element);
  //
  // element = document.getElementById('gene-search-ui');
  // element && render(GeneSearchUI(store), element);
});
