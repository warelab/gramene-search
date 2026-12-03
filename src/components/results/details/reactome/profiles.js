// Colour profiles of the Reactome diagram viewer (DiagramJs), from
// https://github.com/reactome/pwp-diagram (src/main/resources/org/reactome/web/diagram/profiles),
// Apache License 2.0. The first of each list is the viewer's default.

export const DIAGRAM_PROFILES = [
 {
  "name": "Modern",
  "properties": {
   "hovering": "#DFDF00",
   "highlight": "#FFFF00",
   "selection": "#0000FF",
   "halo": "#CF7C00",
   "flag": "#FF00FF",
   "trigger": "#6666FF",
   "text": "#0000FF",
   "button": "#00FF00",
   "disease": "#FF0000"
  },
  "attachment": {
   "fill": "#FFFFFF",
   "stroke": "#000000",
   "text": "#0000FF",
   "lighterText": "#1010FF",
   "fadeOutText": "#2020FF"
  },
  "cell": {
   "fill": "#F0C59A",
   "stroke": "#FF8637",
   "lighterFill": "#F5D8BB",
   "lighterStroke": "#FF8637",
   "fadeOutFill": "#F5D8BB",
   "fadeOutStroke": "#FF8637",
   "text": "#0000FF",
   "lighterText": "#1010FF",
   "fadeOutText": "#2020FF"
  },
  "cellNucleus": {
   "fill": "#ABD1E3",
   "stroke": "#1F88A7",
   "lighterFill": "#D3E7F0",
   "lighterStroke": "#62ACC1",
   "fadeOutFill": "#D4CAB8",
   "fadeOutStroke": "#B4C0B8",
   "text": "#0000FF",
   "lighterText": "#1010FF",
   "fadeOutText": "#2020FF"
  },
  "chemical": {
   "fill": "#A5D791",
   "stroke": "#85AF75",
   "lighterFill": "#DEE7C8",
   "lighterStroke": "#9DBF91",
   "fadeOutFill": "#D2CC97",
   "fadeOutStroke": "#BFC78F",
   "text": "#0000FF",
   "lighterText": "#1010FF",
   "fadeOutText": "#2020FF"
  },
  "chemicaldrug": {
   "fill": "#B89AE6",
   "stroke": "#9E74DE",
   "lighterFill": "#DEE7C8",
   "lighterStroke": "#9DBF91",
   "fadeOutFill": "#D2CC97",
   "fadeOutStroke": "#BFC78F",
   "text": "#A00000",
   "lighterText": "#1010FF",
   "fadeOutText": "#2020FF"
  },
  "compartment": {
   "fill": "rgba(235, 178, 121, 0.5)",
   "stroke": "#FF8637",
   "lighterFill": "rgba(242, 203, 165, 0.5)",
   "lighterStroke": "#FF8637",
   "fadeOutFill": "rgba(242, 203, 165, 0.5)",
   "fadeOutStroke": "#FF8637",
   "text": "#0000FF",
   "lighterText": "#000000",
   "fadeOutText": "#000000"
  },
  "complex": {
   "fill": "#ABD1E3",
   "stroke": "#1F88A7",
   "lighterFill": "#D3E7F0",
   "lighterStroke": "#62ACC1",
   "fadeOutFill": "#D4CAB8",
   "fadeOutStroke": "#B4C0B8",
   "text": "#0000FF",
   "lighterText": "#1010FF",
   "fadeOutText": "#2020FF"
  },
  "complexdrug": {
   "fill": "#B89AE6",
   "stroke": "#9E74DE",
   "lighterFill": "#DEE7C8",
   "lighterStroke": "#9DBF91",
   "fadeOutFill": "#D2CC97",
   "fadeOutStroke": "#BFC78F",
   "text": "#A00000",
   "lighterText": "#1010FF",
   "fadeOutText": "#2020FF"
  },
  "entity": {
   "fill": "#000000",
   "stroke": "#000000",
   "text": "#0000FF",
   "lighterText": "#1010FF",
   "fadeOutText": "#2020FF"
  },
  "entityset": {
   "fill": "#A0BBCD",
   "stroke": "#6A6AE3",
   "lighterFill": "#CDDCE5",
   "lighterStroke": "#4D4DDD",
   "fadeOutFill": "#BDBFBB",
   "fadeOutStroke": "#9699BF",
   "text": "#0000FF",
   "lighterText": "#1010FF",
   "fadeOutText": "#2020FF"
  },
  "entitysetdrug": {
   "fill": "#B89AE6",
   "stroke": "#9E74DE",
   "lighterFill": "#DEE7C8",
   "lighterStroke": "#9DBF91",
   "fadeOutFill": "#D2CC97",
   "fadeOutStroke": "#BFC78F",
   "text": "#A00000",
   "lighterText": "#1010FF",
   "fadeOutText": "#2020FF"
  },
  "flowline": {
   "fill": "#000000",
   "stroke": "#333333",
   "lighterFill": "#000000",
   "lighterStroke": "#000000",
   "fadeOutFill": "#6C6C6C",
   "fadeOutStroke": "#6C6C6C",
   "text": "#0000FF",
   "lighterText": "#1010FF",
   "fadeOutText": "#2020FF"
  },
  "gene": {
   "fill": "#F3D1AF",
   "stroke": "#000000",
   "lighterFill": "#CCCCCC",
   "lighterStroke": "#4b8175",
   "fadeOutFill": "#CCCCCC",
   "fadeOutStroke": "#CCCCCC",
   "text": "#0000FF",
   "lighterText": "#1010FF",
   "fadeOutText": "#2020FF"
  },
  "interactor": {
   "fill": "#FFFFFF",
   "stroke": "#333333",
   "lighterFill": "#6E6E6E",
   "lighterStroke": "#6E6E6E",
   "fadeOutFill": "#6E6E6E",
   "fadeOutStroke": "#6E6E6E",
   "text": "#0000FF",
   "lighterText": "#1010FF",
   "fadeOutText": "#2020FF"
  },
  "link": {
   "fill": "#FFFFFF",
   "stroke": "#555555",
   "lighterFill": "#6E6E6E",
   "lighterStroke": "#6E6E6E",
   "fadeOutFill": "#6E6E6E",
   "fadeOutStroke": "#6E6E6E",
   "text": "#0000FF",
   "lighterText": "#1010FF",
   "fadeOutText": "#2020FF"
  },
  "note": {
   "fill": "#0000FF",
   "stroke": "#0000FF",
   "lighterFill": "#6C6C6C",
   "lighterStroke": "#6C6C6C",
   "fadeOutFill": "#000000",
   "fadeOutStroke": "#000000",
   "text": "#666666",
   "lighterText": "#666666",
   "fadeOutText": "#666666"
  },
  "otherentity": {
   "fill": "#A5D791",
   "stroke": "#85AF75",
   "lighterFill": "#DEE7C8",
   "lighterStroke": "#9DBF91",
   "fadeOutFill": "#D2CC97",
   "fadeOutStroke": "#BFC78F",
   "text": "#0000FF",
   "lighterText": "#1010FF",
   "fadeOutText": "#2020FF"
  },
  "processnode": {
   "fill": "#A5D791",
   "stroke": "#85AF75",
   "lighterFill": "#DEE7C8",
   "lighterStroke": "#9DBF91",
   "fadeOutFill": "#D2CC97",
   "fadeOutStroke": "#BFC78F",
   "text": "#0000FF",
   "lighterText": "#1010FF",
   "fadeOutText": "#2020FF"
  },
  "encapsulatednode": {
   "fill": "#A5D791",
   "stroke": "#85AF75",
   "lighterFill": "#DEE7C8",
   "lighterStroke": "#9DBF91",
   "fadeOutFill": "#D2CC97",
   "fadeOutStroke": "#BFC78F",
   "text": "#0000FF",
   "lighterText": "#1010FF",
   "fadeOutText": "#2020FF"
  },
  "protein": {
   "fill": "#8DC7BB",
   "stroke": "#4A9586",
   "lighterFill": "#C4E2DC",
   "lighterStroke": "#A4CAC2",
   "fadeOutFill": "#C8C6A8",
   "fadeOutStroke": "#B1BEA3",
   "text": "#0000FF",
   "lighterText": "#1010FF",
   "fadeOutText": "#2020FF"
  },
  "proteindrug": {
   "fill": "#B89AE6",
   "stroke": "#9E74DE",
   "lighterFill": "#DEE7C8",
   "lighterStroke": "#9DBF91",
   "fadeOutFill": "#D2CC97",
   "fadeOutStroke": "#BFC78F",
   "text": "#A00000",
   "lighterText": "#1010FF",
   "fadeOutText": "#2020FF"
  },
  "reaction": {
   "fill": "#FFFFFF",
   "stroke": "#000000",
   "lighterFill": "#6E6E6E",
   "lighterStroke": "#6E6E6E",
   "fadeOutFill": "#6E6E6E",
   "fadeOutStroke": "#6E6E6E",
   "text": "#0000FF",
   "lighterText": "#1010FF",
   "fadeOutText": "#2020FF"
  },
  "rna": {
   "fill": "#A5D791",
   "stroke": "#85AF75",
   "lighterFill": "#DEE7C8",
   "lighterStroke": "#9DBF91",
   "fadeOutFill": "#D2CC97",
   "fadeOutStroke": "#BFC78F",
   "text": "#0000FF",
   "lighterText": "#1010FF",
   "fadeOutText": "#2020FF"
  },
  "rnadrug": {
   "fill": "#B89AE6",
   "stroke": "#9E74DE",
   "lighterFill": "#DEE7C8",
   "lighterStroke": "#9DBF91",
   "fadeOutFill": "#D2CC97",
   "fadeOutStroke": "#BFC78F",
   "text": "#A00000",
   "lighterText": "#1010FF",
   "fadeOutText": "#2020FF"
  },
  "stoichiometry": {
   "fill": "#0000FF",
   "stroke": "#0000FF",
   "text": "#0000FF",
   "lighterText": "#1010FF",
   "fadeOutText": "#2020FF"
  },
  "thumbnail": {
   "node": "#FF7700",
   "edge": "#FFFFFF",
   "hovering": "#000011",
   "highlight": "#FF7700",
   "selection": "#FF5A00"
  }
 },
 {
  "name": "Standard",
  "properties": {
   "hovering": "#DFDF00",
   "highlight": "#DFDF00",
   "selection": "#4D4DFF",
   "halo": "#E2B066",
   "flag": "#FF00FF",
   "trigger": "#6666FF",
   "text": "#000000",
   "button": "#00FF00",
   "disease": "#FF0000"
  },
  "attachment": {
   "fill": "#FFFFFFF",
   "stroke": "#000000",
   "lighterFill": "#FFFFFFF",
   "lighterStroke": "#000000",
   "fadeOutFill": "#FFFFFFF",
   "fadeOutStroke": "#000000",
   "text": "#0000FF",
   "lighterText": "#8080FF",
   "fadeOutText": "#0000FF"
  },
  "cell": {
   "fill": "rgba(248, 244, 244, 0.5)",
   "stroke": "rgba(255, 153, 102, 1)",
   "lighterFill": "rgba(248, 244, 244, 0.5)",
   "lighterStroke": "rgba(255, 153, 102, 1)",
   "fadeOutFill": "rgba(248, 244, 244, 0.5)",
   "fadeOutStroke": "rgba(255, 153, 102, 1)",
   "text": "#0000FF",
   "lighterText": "#1010FF",
   "fadeOutText": "#2020FF"
  },
  "cellNucleus": {
   "fill": "#CCFFFF",
   "stroke": "#000000",
   "lighterFill": "#E2FFFF",
   "lighterStroke": "#6C6C6C",
   "fadeOutFill": "#CBDEDE",
   "fadeOutStroke": "#000000",
   "text": "#0000FF",
   "lighterText": "#1010FF",
   "fadeOutText": "#2020FF"
  },
  "chemical": {
   "fill": "#CCFFCC",
   "stroke": "#000000",
   "lighterFill": "#E2FFE2",
   "lighterStroke": "#000000",
   "fadeOutFill": "#CCDECC",
   "fadeOutStroke": "#6C6C6C",
   "text": "#000000",
   "lighterText": "#000000",
   "fadeOutText": "#000000"
  },
  "chemicaldrug": {
   "fill": "#ABACD0",
   "stroke": "#000000",
   "lighterFill": "#E2FFE2",
   "lighterStroke": "#000000",
   "fadeOutFill": "#CCDECC",
   "fadeOutStroke": "#6C6C6C",
   "text": "#A00000",
   "lighterText": "#000000",
   "fadeOutText": "#000000"
  },
  "compartment": {
   "fill": "rgba(248, 244, 244, 0.5)",
   "stroke": "rgba(255, 153, 102, 1)",
   "lighterFill": "rgba(248, 244, 244, 0.5)",
   "lighterStroke": "rgba(255, 153, 102, 1)",
   "fadeOutFill": "rgba(248, 244, 244, 0.5)",
   "fadeOutStroke": "rgba(255, 153, 102, 1)",
   "text": "#000000",
   "lighterText": "#000000",
   "fadeOutText": "#000000"
  },
  "complex": {
   "fill": "#CCFFFF",
   "stroke": "#000000",
   "lighterFill": "#E2FFFF",
   "lighterStroke": "#6C6C6C",
   "fadeOutFill": "#CBDEDE",
   "fadeOutStroke": "#000000",
   "text": "#000000",
   "lighterText": "#000000",
   "fadeOutText": "#000000"
  },
  "complexdrug": {
   "fill": "#ABACD0",
   "stroke": "#000000",
   "lighterFill": "#E2FFE2",
   "lighterStroke": "#000000",
   "fadeOutFill": "#CCDECC",
   "fadeOutStroke": "#6C6C6C",
   "text": "#A00000",
   "lighterText": "#000000",
   "fadeOutText": "#000000"
  },
  "entity": {
   "fill": "#CCFFCC",
   "stroke": "#000000",
   "lighterFill": "#E2FFE2",
   "lighterStroke": "#6C6C6C",
   "fadeOutFill": "#CCDECC",
   "fadeOutStroke": "#000000",
   "text": "#000000",
   "lighterText": "#000000",
   "fadeOutText": "#000000"
  },
  "entityset": {
   "fill": "#CCFFFF",
   "stroke": "#000000",
   "lighterFill": "#E2FFFF",
   "lighterStroke": "#6C6C6C",
   "fadeOutFill": "#CBDEDE",
   "fadeOutStroke": "#000000",
   "text": "#000000",
   "lighterText": "#000000",
   "fadeOutText": "#000000"
  },
  "entitysetdrug": {
   "fill": "#ABACD0",
   "stroke": "#000000",
   "lighterFill": "#E2FFE2",
   "lighterStroke": "#000000",
   "fadeOutFill": "#CCDECC",
   "fadeOutStroke": "#6C6C6C",
   "text": "#A00000",
   "lighterText": "#000000",
   "fadeOutText": "#000000"
  },
  "flowline": {
   "fill": "#000000",
   "stroke": "#000000",
   "lighterFill": "#6C6C6C",
   "lighterStroke": "#6C6C6C",
   "fadeOutFill": "#000000",
   "fadeOutStroke": "#000000",
   "text": "#000000",
   "lighterText": "#000000",
   "fadeOutText": "#000000"
  },
  "gene": {
   "fill": "#FFFFFF",
   "stroke": "#000000",
   "lighterFill": "#CCCCCC",
   "lighterStroke": "#4b8175",
   "fadeOutFill": "#CCCCCC",
   "fadeOutStroke": "#CCCCCC",
   "text": "#000000",
   "lighterText": "#000000",
   "fadeOutText": "#000000"
  },
  "interactor": {
   "fill": "#FFFFFF",
   "stroke": "#000000",
   "lighterFill": "#FFFFFF",
   "lighterStroke": "#6C6C6C",
   "fadeOutFill": "#FFFFFF",
   "fadeOutStroke": "#000000",
   "text": "#000000",
   "lighterText": "#000000",
   "fadeOutText": "#000000"
  },
  "link": {
   "fill": "#000000",
   "stroke": "#000000",
   "lighterFill": "#6C6C6C",
   "lighterStroke": "#6C6C6C",
   "fadeOutFill": "#000000",
   "fadeOutStroke": "#000000",
   "text": "#000000",
   "lighterText": "#000000",
   "fadeOutText": "#000000"
  },
  "note": {
   "fill": "#000000",
   "stroke": "#000000",
   "lighterFill": "#6C6C6C",
   "lighterStroke": "#000000",
   "fadeOutFill": "#000000",
   "fadeOutStroke": "#000000",
   "text": "#666666",
   "lighterText": "#666666",
   "fadeOutText": "#666666"
  },
  "otherentity": {
   "fill": "#CCFFCC",
   "stroke": "#000000",
   "lighterFill": "#E2FFE2",
   "lighterStroke": "#6C6C6C",
   "fadeOutFill": "#CCDECC",
   "fadeOutStroke": "#000000",
   "text": "#000000",
   "lighterText": "#000000",
   "fadeOutText": "#000000"
  },
  "processnode": {
   "fill": "#CCFFCC",
   "stroke": "#000000",
   "lighterFill": "#E2FFE2",
   "lighterStroke": "#6C6C6C",
   "fadeOutFill": "#CCDECC",
   "fadeOutStroke": "#000000",
   "text": "#000000",
   "lighterText": "#000000",
   "fadeOutText": "#000000"
  },
  "encapsulatednode": {
   "fill": "#CCFFCC",
   "stroke": "#000000",
   "lighterFill": "#E2FFE2",
   "lighterStroke": "#6C6C6C",
   "fadeOutFill": "#CCDECC",
   "fadeOutStroke": "#000000",
   "text": "#000000",
   "lighterText": "#000000",
   "fadeOutText": "#000000"
  },
  "protein": {
   "fill": "#CCFFCC",
   "stroke": "#000000",
   "lighterFill": "#E2FFE2",
   "lighterStroke": "#000000",
   "fadeOutFill": "#CCDECC",
   "fadeOutStroke": "#000000",
   "text": "#000000",
   "lighterText": "#000000",
   "fadeOutText": "#000000"
  },
  "proteindrug": {
   "fill": "#ABACD0",
   "stroke": "#000000",
   "lighterFill": "#E2FFE2",
   "lighterStroke": "#000000",
   "fadeOutFill": "#CCDECC",
   "fadeOutStroke": "#6C6C6C",
   "text": "#A00000",
   "lighterText": "#000000",
   "fadeOutText": "#000000"
  },
  "reaction": {
   "fill": "#FFFFFF",
   "stroke": "#000000",
   "lighterFill": "#6E6E6E",
   "lighterStroke": "#6E6E6E",
   "fadeOutFill": "#6E6E6E",
   "fadeOutStroke": "#6E6E6E",
   "text": "#000000",
   "lighterText": "#000000",
   "fadeOutText": "#000000"
  },
  "rna": {
   "fill": "#CCFFCC",
   "stroke": "#000000",
   "lighterFill": "#E2FFE2",
   "lighterStroke": "#6C6C6C",
   "fadeOutFill": "#CCDECC",
   "fadeOutStroke": "#000000",
   "text": "#000000",
   "lighterText": "#000000",
   "fadeOutText": "#000000"
  },
  "rnadrug": {
   "fill": "#ABACD0",
   "stroke": "#000000",
   "lighterFill": "#E2FFE2",
   "lighterStroke": "#000000",
   "fadeOutFill": "#CCDECC",
   "fadeOutStroke": "#6C6C6C",
   "text": "#A00000",
   "lighterText": "#000000",
   "fadeOutText": "#000000"
  },
  "stoichiometry": {
   "fill": "#FFFFFF",
   "stroke": "#0000FF",
   "lighterFill": "#FFFFFF",
   "lighterStroke": "#0000FF",
   "fadeOutFill": "#FFFFFF",
   "fadeOutStroke": "#0000FF",
   "text": "#000000",
   "lighterText": "#000000",
   "fadeOutText": "#000000"
  },
  "thumbnail": {
   "node": "#FF7700",
   "edge": "#FFFFFF",
   "hovering": "#DFDF00",
   "highlight": "#DFDF00",
   "selection": "#62A9FF"
  }
 }
];

export const ANALYSIS_PROFILES = [
 {
  "name": "Standard",
  "enrichment": {
   "gradient": {
    "min": "#F8DE36",
    "stop": null,
    "max": "#8F8A05"
   },
   "text": "#000000"
  },
  "expression": {
   "gradient": {
    "min": "#F4FA58",
    "stop": null,
    "max": "#2E64FE"
   },
   "legend": {
    "median": "#000000",
    "hover": "#FF0000"
   },
   "text": "#FFFFFF"
  },
  "ribbon": "#673AB7"
 },
 {
  "name": "Copper Plus",
  "enrichment": {
   "gradient": {
    "min": "#FFFFCA",
    "stop": null,
    "max": "#FFFF50"
   },
   "text": "#000000"
  },
  "expression": {
   "gradient": {
    "min": "#FFFF00",
    "stop": "#56D7EE",
    "max": "#0000FF"
   },
   "legend": {
    "median": "#000000",
    "hover": "#FF0000"
   },
   "text": "#FFFFFF"
  },
  "ribbon": "#FB8C00"
 },
 {
  "name": "Strosobar",
  "enrichment": {
   "gradient": {
    "min": "#FFFFCA",
    "stop": null,
    "max": "#FFFF50"
   },
   "text": "#000000"
  },
  "expression": {
   "gradient": {
    "min": "#D65C33",
    "stop": "#FFFF4D",
    "max": "#85AD33"
   },
   "legend": {
    "median": "#000000",
    "hover": "#FF0000"
   },
   "text": "#FFFFFF"
  },
  "ribbon": "#2196F3"
 }
];
