import {
  buildPermissionTree,
  type PermissionRow,
} from './build-permission-tree.js';

function makeRow(
  overrides: Partial<PermissionRow> & { id: number },
): PermissionRow {
  return {
    id: overrides.id,
    permission_name: overrides.permission_name ?? `perm-${overrides.id}`,
    permission_type: overrides.permission_type ?? 0,
    permission_key: overrides.permission_key ?? `key:${overrides.id}`,
    icon: overrides.icon ?? null,
    route_path: overrides.route_path ?? null,
    component_path: overrides.component_path ?? null,
    parent_id: overrides.parent_id ?? 0,
    sort: overrides.sort ?? 0,
  };
}

describe('buildPermissionTree', () => {
  it('builds a multi-level tree sorted by sort asc then id asc', () => {
    const rows: PermissionRow[] = [
      makeRow({ id: 2, permission_name: '商品管理', parent_id: 0, sort: 2 }),
      makeRow({ id: 1, permission_name: '系统管理', parent_id: 0, sort: 1 }),
      makeRow({
        id: 12,
        permission_name: '角色管理',
        parent_id: 1,
        permission_type: 1,
        sort: 2,
      }),
      makeRow({
        id: 11,
        permission_name: '用户管理',
        parent_id: 1,
        permission_type: 1,
        sort: 1,
      }),
      makeRow({
        id: 111,
        permission_name: '新增用户',
        parent_id: 11,
        permission_type: 2,
        sort: 1,
      }),
    ];

    const tree = buildPermissionTree(rows);
    expect(tree.map((n) => n.id)).toEqual([1, 2]);
    expect(tree[0].children.map((n) => n.id)).toEqual([11, 12]);
    expect(tree[0].children[0].children.map((n) => n.id)).toEqual([111]);
    expect(tree[1].children).toEqual([]);
  });

  it('treats orphaned nodes (whose parent is missing) as top-level without dropping them', () => {
    const rows: PermissionRow[] = [
      makeRow({ id: 10, parent_id: 999, permission_type: 1, sort: 1 }),
    ];

    const tree = buildPermissionTree(rows);
    expect(tree).toHaveLength(1);
    expect(tree[0].id).toBe(10);
  });

  it('avoids infinite recursion on cyclic parent references', () => {
    const rows: PermissionRow[] = [
      makeRow({ id: 1, parent_id: 2, sort: 1 }),
      makeRow({ id: 2, parent_id: 1, sort: 2 }),
    ];

    const tree = buildPermissionTree(rows);
    expect(Array.isArray(tree)).toBe(true);
    expect(tree.length).toBeGreaterThanOrEqual(0);
  });
});
