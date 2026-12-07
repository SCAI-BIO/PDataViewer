import { describe, expect, it } from "vitest";

import { prepareChordData } from "./chord-data";
import type { ChordDiagramData, ChordNode } from "../types";

function makeNode(group: string, name: string): ChordNode {
  return { group, name };
}

describe("prepareChordData", () => {
  it("resolves a connection between two cohorts", () => {
    const data: ChordDiagramData = {
      nodes: [
        { name: "Age", group: "PPMI" },
        { name: "Age at enrollment", group: "BioFIND" },
      ],
      links: [
        {
          source: makeNode("PPMI", "Age"),
          target: makeNode("BioFIND", "Age at enrollment"),
        },
      ],
    };

    const result = prepareChordData(data);

    expect(result.chunks).toHaveLength(1);
    expect(result.chunks[0]?.nodes).toHaveLength(2);
    expect(result.chunks[0]?.links).toHaveLength(1);
    expect(result.diagnostics.unlinkedNodes).toBe(0);
  });

  it("resolves the requested cohort when node labels repeat", () => {
    const data: ChordDiagramData = {
      nodes: [
        { name: "Age", group: "PPMI" },
        { name: "Age", group: "BioFIND" },
        { name: "Enrollment age", group: "PPMI" },
      ],
      links: [
        {
          source: makeNode("BioFIND", "Age"),
          target: makeNode("PPMI", "Enrollment age"),
        },
      ],
    };

    const result = prepareChordData(data);
    const links = result.chunks.flatMap((chunk) => chunk.links);

    expect(links).toHaveLength(1);

    const edge = links[0];

    expect(edge).toBeDefined();

    if (!edge) return;

    expect(new Set([edge.sourceId, edge.targetId])).toEqual(
      new Set([
        JSON.stringify(["BioFIND", "Age"]),
        JSON.stringify(["PPMI", "Enrollment age"]),
      ]),
    );
  });

  it("keeps identically named variables on separate mappings", () => {
    const a = makeNode("Study A", "age");
    const b = makeNode("Study B", "age");
    const c = makeNode("Study C", "age");
    const d = makeNode("Study D", "onset_age");

    const result = prepareChordData(
      {
        nodes: [a, b, c, d],
        links: [
          { source: a, target: b },
          { source: c, target: d },
        ],
      },
      2,
    );

    expect(result.chunks.map((chunk) => chunk.links)).toEqual([
      [
        {
          sourceId: JSON.stringify(["Study A", "age"]),
          targetId: JSON.stringify(["Study B", "age"]),
        },
      ],
      [
        {
          sourceId: JSON.stringify(["Study C", "age"]),
          targetId: JSON.stringify(["Study D", "onset_age"]),
        },
      ],
    ]);
    expect(result.diagnostics.unresolvedLinks).toBe(0);
    expect(result.diagnostics.oversizedComponents).toBe(0);
  });

  it("does not confuse composite keys containing separators", () => {
    const data: ChordDiagramData = {
      nodes: [
        { name: "C", group: "A|B" },
        { name: "B|C", group: "A" },
      ],
      links: [],
    };

    const result = prepareChordData(data);

    const nodes = result.chunks.flatMap((chunk) => chunk.nodes);

    expect(nodes).toHaveLength(2);
    expect(new Set(nodes.map((node) => node.id)).size).toBe(2);
    expect(result.diagnostics.duplicateNodes).toBe(0);
  });

  it("keeps oversized connected components intact", () => {
    const data: ChordDiagramData = {
      nodes: [
        { name: "A1", group: "A" },
        { name: "B1", group: "B" },
        { name: "A2", group: "A" },
        { name: "B2", group: "B" },
        { name: "Unlinked", group: "C" },
      ],
      links: [
        { source: makeNode("A", "A1"), target: makeNode("B", "B1") },
        { source: makeNode("B", "B1"), target: makeNode("A", "A2") },
        { source: makeNode("A", "A2"), target: makeNode("B", "B2") },
      ],
    };

    const result = prepareChordData(data, 3);

    expect(result.chunks).toHaveLength(2);

    expect(result.chunks[0]?.nodes).toHaveLength(4);
    expect(result.chunks[0]?.links).toHaveLength(3);

    expect(result.chunks[1]?.nodes).toHaveLength(1);
    expect(result.chunks[1]?.links).toHaveLength(0);

    expect(result.diagnostics.oversizedComponents).toBe(1);
  });

  it("keeps independent components on separate pages when necessary", () => {
    const data: ChordDiagramData = {
      nodes: [
        { name: "A1", group: "A" },
        { name: "B1", group: "B" },
        { name: "A2", group: "A" },
        { name: "B2", group: "B" },
      ],
      links: [
        { source: makeNode("A", "A1"), target: makeNode("B", "B1") },
        { source: makeNode("A", "A2"), target: makeNode("B", "B2") },
      ],
    };

    const result = prepareChordData(data, 3);

    expect(result.chunks).toHaveLength(2);
    expect(result.chunks.every((chunk) => chunk.nodes.length <= 3)).toBe(true);

    expect(result.chunks.flatMap((chunk) => chunk.links)).toHaveLength(2);
  });

  it("deduplicates nodes and undirected links", () => {
    const data: ChordDiagramData = {
      nodes: [
        { name: "Age", group: "PPMI" },
        { name: "Age", group: "PPMI" },
        { name: "Enrollment age", group: "BioFIND" },
      ],
      links: [
        {
          source: makeNode("PPMI", "Age"),
          target: makeNode("BioFIND", "Enrollment age"),
        },
        {
          source: makeNode("BioFIND", "Enrollment age"),
          target: makeNode("PPMI", "Age"),
        },
      ],
    };

    const result = prepareChordData(data);

    expect(result.chunks[0]?.nodes).toHaveLength(2);
    expect(result.chunks[0]?.links).toHaveLength(1);

    expect(result.diagnostics.duplicateNodes).toBe(1);
    expect(result.diagnostics.duplicateLinks).toBe(1);
  });

  it("reports links that cannot be resolved", () => {
    const data: ChordDiagramData = {
      nodes: [
        { name: "Age", group: "PPMI" },
        { name: "Score", group: "PPMI" },
      ],
      links: [
        { source: makeNode("PPMI", "Age"), target: makeNode("PPMI", "Score") },
        {
          source: makeNode("PPMI", "Age"),
          target: makeNode("BioFIND", "Missing variable"),
        },
      ],
    };

    const result = prepareChordData(data);

    expect(result.diagnostics.unresolvedLinks).toBe(2);
    expect(result.chunks[0]?.links).toHaveLength(0);
  });

  it("returns an empty result for empty API data", () => {
    const result = prepareChordData({
      nodes: [],
      links: [],
    });

    expect(result.chunks).toEqual([]);
    expect(result.diagnostics.unresolvedLinks).toBe(0);
  });

  it("rejects invalid chunk sizes", () => {
    const data: ChordDiagramData = {
      nodes: [],
      links: [],
    };

    expect(() => prepareChordData(data, 0)).toThrow(RangeError);
    expect(() => prepareChordData(data, -1)).toThrow(RangeError);
    expect(() => prepareChordData(data, 2.5)).toThrow(RangeError);
  });

  it("does not modify the original API data", () => {
    const nodes = Object.freeze([
      Object.freeze({ name: "B", group: "PPMI" }),
      Object.freeze({ name: "A", group: "BioFIND" }),
    ]);

    const links = Object.freeze([
      Object.freeze({
        source: makeNode("PPMI", "B"),
        target: makeNode("BioFIND", "A"),
      }),
    ]);

    prepareChordData({ nodes, links });

    expect(nodes[0]?.name).toBe("B");
    expect(nodes[1]?.name).toBe("A");
    expect(links[0]?.source).toEqual(makeNode("PPMI", "B"));
  });

  it("rejects nodes with empty names or cohort identifiers", () => {
    const data: ChordDiagramData = {
      nodes: [
        { name: "", group: "PPMI" },
        { name: "   ", group: "BioFIND" },
        { name: "Age", group: "" },
        { name: "Score", group: "   " },
        { name: "Age", group: "PPMI" },
      ],
      links: [],
    };

    const result = prepareChordData(data);

    expect(result.chunks).toEqual([
      {
        nodes: [
          {
            id: JSON.stringify(["PPMI", "Age"]),
            name: "Age",
            group: "PPMI",
          },
        ],
        links: [],
      },
    ]);

    expect(result.diagnostics).toEqual({
      unresolvedLinks: 0,
      duplicateLinks: 0,
      duplicateNodes: 0,
      invalidNodes: 4,
      unlinkedNodes: 1,
      oversizedComponents: 0,
    });
  });

  it("normalizes whitespace before deduplicating nodes and links", () => {
    const data: ChordDiagramData = {
      nodes: [
        { name: " Age ", group: " PPMI " },
        { name: "Age", group: "PPMI" },
        { name: " Enrollment age ", group: " BioFIND " },
      ],
      links: [
        {
          source: makeNode("PPMI", " Age "),
          target: makeNode("BioFIND", " Enrollment age "),
        },
        {
          source: makeNode("BioFIND", "Enrollment age"),
          target: makeNode("PPMI", "Age"),
        },
      ],
    };

    const result = prepareChordData(data);

    expect(result.chunks).toEqual([
      {
        nodes: [
          {
            id: JSON.stringify(["BioFIND", "Enrollment age"]),
            name: "Enrollment age",
            group: "BioFIND",
          },
          {
            id: JSON.stringify(["PPMI", "Age"]),
            name: "Age",
            group: "PPMI",
          },
        ],
        links: [
          {
            sourceId: JSON.stringify(["BioFIND", "Enrollment age"]),
            targetId: JSON.stringify(["PPMI", "Age"]),
          },
        ],
      },
    ]);

    expect(result.diagnostics).toEqual({
      unresolvedLinks: 0,
      duplicateLinks: 1,
      duplicateNodes: 1,
      invalidNodes: 0,
      unlinkedNodes: 0,
      oversizedComponents: 0,
    });
  });

  it("reports links with blank or missing endpoints", () => {
    const data: ChordDiagramData = {
      nodes: [
        { name: "Age", group: "PPMI" },
        { name: "Enrollment age", group: "BioFIND" },
      ],
      links: [
        {
          source: makeNode("PPMI", ""),
          target: makeNode("BioFIND", "Enrollment age"),
        },
        { source: makeNode("PPMI", "Age"), target: makeNode("PPMI", "   ") },
        { source: makeNode("PPMI", ""), target: makeNode("PPMI", "") },
        {
          source: makeNode("PPMI", "Unknown source"),
          target: makeNode("BioFIND", "Enrollment age"),
        },
        {
          source: makeNode("PPMI", "Age"),
          target: makeNode("BioFIND", "Unknown target"),
        },
        {
          source: makeNode("PPMI", "Age"),
          target: makeNode("BioFIND", "Enrollment age"),
        },
      ],
    };

    const result = prepareChordData(data);

    expect(result.chunks).toHaveLength(1);
    expect(result.chunks[0]?.nodes).toHaveLength(2);
    expect(result.chunks[0]?.links).toEqual([
      {
        sourceId: JSON.stringify(["BioFIND", "Enrollment age"]),
        targetId: JSON.stringify(["PPMI", "Age"]),
      },
    ]);

    expect(result.diagnostics.unresolvedLinks).toBe(5);
    expect(result.diagnostics.unlinkedNodes).toBe(0);
  });

  it("deduplicates resolved edges between identically named variables", () => {
    const data: ChordDiagramData = {
      nodes: [
        { name: "Age", group: "PPMI" },
        { name: "Age", group: "BioFIND" },
      ],
      links: [
        { source: makeNode("PPMI", "Age"), target: makeNode("BioFIND", "Age") },
      ],
    };

    const result = prepareChordData(data);

    expect(result.chunks).toHaveLength(1);
    expect(result.chunks[0]?.nodes).toHaveLength(2);

    expect(result.chunks[0]?.links).toEqual([
      {
        sourceId: JSON.stringify(["BioFIND", "Age"]),
        targetId: JSON.stringify(["PPMI", "Age"]),
      },
    ]);

    expect(result.diagnostics.unresolvedLinks).toBe(0);
    expect(result.diagnostics.duplicateLinks).toBe(0);
    expect(result.diagnostics.unlinkedNodes).toBe(0);
  });

  it("traverses cyclic graphs without duplicating nodes or edges", () => {
    const data: ChordDiagramData = {
      nodes: [
        { name: "A1", group: "A" },
        { name: "B1", group: "B" },
        { name: "C1", group: "C" },
      ],
      links: [
        { source: makeNode("A", "A1"), target: makeNode("B", "B1") },
        { source: makeNode("B", "B1"), target: makeNode("C", "C1") },
        { source: makeNode("C", "C1"), target: makeNode("A", "A1") },
      ],
    };

    const result = prepareChordData(data);

    expect(result.chunks).toHaveLength(1);

    expect(result.chunks[0]?.nodes.map((node) => node.id)).toEqual([
      JSON.stringify(["A", "A1"]),
      JSON.stringify(["B", "B1"]),
      JSON.stringify(["C", "C1"]),
    ]);

    expect(result.chunks[0]?.links).toEqual([
      {
        sourceId: JSON.stringify(["A", "A1"]),
        targetId: JSON.stringify(["B", "B1"]),
      },
      {
        sourceId: JSON.stringify(["B", "B1"]),
        targetId: JSON.stringify(["C", "C1"]),
      },
      {
        sourceId: JSON.stringify(["A", "A1"]),
        targetId: JSON.stringify(["C", "C1"]),
      },
    ]);

    expect(result.diagnostics).toEqual({
      unresolvedLinks: 0,
      duplicateLinks: 0,
      duplicateNodes: 0,
      invalidNodes: 0,
      unlinkedNodes: 0,
      oversizedComponents: 0,
    });
  });

  it("packs independent components up to the exact page capacity", () => {
    const data: ChordDiagramData = {
      nodes: [
        { name: "A1", group: "A" },
        { name: "B1", group: "B" },
        { name: "A2", group: "A" },
        { name: "B2", group: "B" },
        { name: "Isolated", group: "C" },
      ],
      links: [
        { source: makeNode("A", "A1"), target: makeNode("B", "B1") },
        { source: makeNode("A", "A2"), target: makeNode("B", "B2") },
      ],
    };

    const result = prepareChordData(data, 4);

    expect(result.chunks).toHaveLength(2);

    expect(result.chunks.map((chunk) => chunk.nodes.length)).toEqual([4, 1]);

    expect(result.chunks.map((chunk) => chunk.links.length)).toEqual([2, 0]);

    expect(result.chunks[1]?.nodes.map((node) => node.name)).toEqual([
      "Isolated",
    ]);

    for (const chunk of result.chunks) {
      const nodeIds = new Set(chunk.nodes.map((node) => node.id));

      for (const link of chunk.links) {
        expect(nodeIds.has(link.sourceId)).toBe(true);
        expect(nodeIds.has(link.targetId)).toBe(true);
      }
    }

    expect(result.diagnostics.oversizedComponents).toBe(0);
    expect(result.diagnostics.unlinkedNodes).toBe(1);
  });

  it("returns no chunks when all nodes are invalid", () => {
    const data: ChordDiagramData = {
      nodes: [
        { name: "", group: "PPMI" },
        { name: "Age", group: "" },
      ],
      links: [
        { source: makeNode("PPMI", "Age"), target: makeNode("PPMI", "Score") },
      ],
    };

    const result = prepareChordData(data);

    expect(result.chunks).toEqual([]);

    expect(result.diagnostics).toEqual({
      unresolvedLinks: 1,
      duplicateLinks: 0,
      duplicateNodes: 0,
      invalidNodes: 2,
      unlinkedNodes: 0,
      oversizedComponents: 0,
    });
  });
});
