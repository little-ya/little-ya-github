export interface PermissionRow {
  id: number;
  permission_name: string;
  permission_type: number;
  permission_key: string;
  icon: string | null;
  route_path: string | null;
  component_path: string | null;
  parent_id: number | null;
  sort: number;
}

export interface PermissionTreeNode extends PermissionRow {
  children: PermissionTreeNode[];
}

function compareNodes(a: PermissionTreeNode, b: PermissionTreeNode): number {
  if (a.sort !== b.sort) {
    return a.sort - b.sort;
  }
  return a.id - b.id;
}

function sortRecursively(nodes: PermissionTreeNode[]): void {
  nodes.sort(compareNodes);
  for (const node of nodes) {
    if (node.children.length > 0) {
      sortRecursively(node.children);
    }
  }
}

export function buildPermissionTree(
  rows: PermissionRow[],
): PermissionTreeNode[] {
  const nodeMap = new Map<number, PermissionTreeNode>();
  for (const row of rows) {
    if (!nodeMap.has(row.id)) {
      nodeMap.set(row.id, { ...row, children: [] });
    }
  }

  const parentOf = new Map<number, number>();
  const roots: PermissionTreeNode[] = [];

  for (const node of nodeMap.values()) {
    const pid = node.parent_id;
    if (pid === null || pid === 0 || pid === node.id || !nodeMap.has(pid)) {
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
