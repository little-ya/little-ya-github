export interface ClassificationRow {
  id: number;
  product_type: string;
  parent_id: number | null;
  sort: number;
  create_at: Date;
  update_at: Date | null;
}

export interface ClassificationTreeNode {
  id: number;
  product_type: string;
  parent_id: number | null;
  sort: number;
  create_at: string;
  update_at: string | null;
  children: ClassificationTreeNode[];
}

function compareNodes(
  a: ClassificationTreeNode,
  b: ClassificationTreeNode,
): number {
  if (a.sort !== b.sort) {
    return a.sort - b.sort;
  }
  return a.id - b.id;
}

function sortRecursively(nodes: ClassificationTreeNode[]): void {
  nodes.sort(compareNodes);
  for (const node of nodes) {
    if (node.children.length > 0) {
      sortRecursively(node.children);
    }
  }
}

export function buildClassificationTree(
  rows: ClassificationRow[],
): ClassificationTreeNode[] {
  const nodeMap = new Map<number, ClassificationTreeNode>();
  for (const row of rows) {
    if (!nodeMap.has(row.id)) {
      nodeMap.set(row.id, {
        id: row.id,
        product_type: row.product_type,
        parent_id: row.parent_id === 0 ? null : row.parent_id,
        sort: row.sort,
        create_at: row.create_at.toISOString(),
        update_at: row.update_at ? row.update_at.toISOString() : null,
        children: [],
      });
    }
  }

  const parentOf = new Map<number, number>();
  const roots: ClassificationTreeNode[] = [];

  for (const node of nodeMap.values()) {
    const pid = node.parent_id;
    if (pid === null || pid === node.id || !nodeMap.has(pid)) {
      roots.push(node);
      continue;
    }

    // 防止异常数据形成循环引用
    let cursor: number | undefined = pid;
    let createsCycle = false;
    const seen = new Set<number>([node.id]);
    while (cursor !== undefined) {
      if (seen.has(cursor)) {
        createsCycle = true;
        break;
      }
      seen.add(cursor);
      cursor = parentOf.get(cursor);
    }

    if (createsCycle) {
      roots.push(node);
      continue;
    }

    parentOf.set(node.id, pid);
    nodeMap.get(pid)!.children.push(node);
  }

  sortRecursively(roots);
  return roots;
}

export function collectDescendantClassificationIds(
  rows: ReadonlyArray<Pick<ClassificationRow, 'id' | 'parent_id'>>,
  targetId: number,
): number[] {
  const exists = rows.some((r) => r.id === targetId);
  if (!exists) {
    return [];
  }

  const childrenMap = new Map<number, number[]>();
  for (const row of rows) {
    if (row.parent_id !== null && row.parent_id !== 0) {
      const list = childrenMap.get(row.parent_id) ?? [];
      list.push(row.id);
      childrenMap.set(row.parent_id, list);
    }
  }

  const result: number[] = [];
  const visited = new Set<number>();
  const queue: number[] = [targetId];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current)) {
      continue;
    }
    visited.add(current);
    result.push(current);

    const children = childrenMap.get(current);
    if (children) {
      for (const childId of children) {
        if (!visited.has(childId)) {
          queue.push(childId);
        }
      }
    }
  }

  return result;
}
