import type { ChordDiagramData, ChordNode } from "../types";

export interface MappingNode extends ChordNode {
  readonly id: string;
}

export interface MappingLink {
  readonly sourceId: string;
  readonly targetId: string;
}

export interface ChordChunk {
  readonly nodes: readonly MappingNode[];
  readonly links: readonly MappingLink[];
}

export interface ChordDataDiagnostics {
  readonly unresolvedLinks: number;
  readonly duplicateLinks: number;
  readonly duplicateNodes: number;
  readonly invalidNodes: number;
  readonly unlinkedNodes: number;
  readonly oversizedComponents: number;
}

export interface PreparedChordData {
  readonly chunks: readonly ChordChunk[];
  readonly diagnostics: ChordDataDiagnostics;
}

function getNodeId(node: ChordNode): string {
  return JSON.stringify([node.group.trim(), node.name.trim()]);
}

function compareNodes(a: MappingNode, b: MappingNode): number {
  return a.group.localeCompare(b.group) || a.name.localeCompare(b.name);
}

/**
 * Prepare API chord data for visualization.
 *
 * Resolve each endpoint by cohort and variable, and deduplicate undirected pairs.
 * Connected components remain together when chunking.
 */
export function prepareChordData(
  data: ChordDiagramData,
  maxNodes = 40,
): PreparedChordData {
  if (!Number.isSafeInteger(maxNodes) || maxNodes < 1) {
    throw new RangeError("maxNodes must be a positive safe integer");
  }

  let duplicateNodes = 0;
  let invalidNodes = 0;
  let duplicateLinks = 0;
  let unresolvedLinks = 0;
  let oversizedComponents = 0;

  // Identify each variable by name AND cohort.
  const nodeMap = new Map<string, MappingNode>();

  for (const rawNode of data.nodes) {
    const name = rawNode.name.trim();
    const group = rawNode.group.trim();

    if (!name || !group) {
      invalidNodes++;
      continue;
    }

    const id = getNodeId({ name, group });

    if (nodeMap.has(id)) {
      duplicateNodes++;
      continue;
    }

    nodeMap.set(id, { id, name, group });
  }

  const nodes = [...nodeMap.values()].toSorted(compareNodes);

  const links: MappingLink[] = [];
  const seenLinks = new Set<string>();
  const adjacency = new Map(
    nodes.map((node) => [node.id, new Set<string>()] as const),
  );

  for (const link of data.links) {
    const source = nodeMap.get(getNodeId(link.source));
    const target = nodeMap.get(getNodeId(link.target));

    if (!source || !target || source.group === target.group) {
      unresolvedLinks++;
      continue;
    }

    const [sourceId, targetId] = [source.id, target.id].toSorted();
    const pair = JSON.stringify([sourceId, targetId]);
    if (seenLinks.has(pair)) {
      duplicateLinks++;
      continue;
    }

    seenLinks.add(pair);
    links.push({ sourceId, targetId });
    adjacency.get(sourceId)?.add(targetId);
    adjacency.get(targetId)?.add(sourceId);
  }

  const unlinkedNodes = nodes.filter(
    (node) => (adjacency.get(node.id)?.size ?? 0) === 0,
  ).length;

  // Find connected components.
  const components: {
    nodes: MappingNode[];
    links: MappingLink[];
  }[] = [];

  const componentByNodeId = new Map<string, number>();

  for (const node of nodes) {
    if (componentByNodeId.has(node.id)) continue;

    const componentIndex = components.length;
    const pending = [node.id];
    const componentNodes: MappingNode[] = [];

    while (pending.length > 0) {
      const id = pending.pop();

      if (id === undefined || componentByNodeId.has(id)) {
        continue;
      }

      componentByNodeId.set(id, componentIndex);

      const current = nodeMap.get(id);

      if (current) {
        componentNodes.push(current);
      }

      for (const neighbor of adjacency.get(id) ?? []) {
        if (!componentByNodeId.has(neighbor)) {
          pending.push(neighbor);
        }
      }
    }

    components.push({
      nodes: componentNodes.toSorted(compareNodes),
      links: [],
    });
  }

  // Assign connections to their components.
  for (const link of links) {
    const index = componentByNodeId.get(link.sourceId);

    if (index !== undefined) {
      components[index]?.links.push(link);
    }
  }

  // Pack complete components into diagram pages.
  const chunks: ChordChunk[] = [];

  let currentNodes: MappingNode[] = [];
  let currentLinks: MappingLink[] = [];

  function flushChunk(): void {
    if (currentNodes.length === 0) return;

    chunks.push({
      nodes: currentNodes,
      links: currentLinks,
    });

    currentNodes = [];
    currentLinks = [];
  }

  for (const component of components) {
    const size = component.nodes.length;

    if (size > maxNodes) {
      oversizedComponents++;
    }

    if (currentNodes.length > 0 && currentNodes.length + size > maxNodes) {
      flushChunk();
    }

    currentNodes.push(...component.nodes);
    currentLinks.push(...component.links);
  }

  flushChunk();

  return {
    chunks,
    diagnostics: {
      unresolvedLinks,
      duplicateLinks,
      duplicateNodes,
      invalidNodes,
      unlinkedNodes,
      oversizedComponents,
    },
  };
}
