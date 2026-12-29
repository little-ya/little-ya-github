import {
  buildAdminPermissionTree,
  type AdminPermissionRow,
} from './build-admin-permission-tree.js';

function makeRow(
  overrides: Partial<AdminPermissionRow> & { id: number },
): AdminPermissionRow {
  return {
    permission_name: `perm-${overrides.id}`,
    permission_type: 1,
    permission_key: `key:${overrides.id}`,
    icon: null,
    route_path: null,
    component_path: null,
    parent_id: 0,
    sort: 0,
    marks: null,
    create_at: '2026-12-29T00:00:00.000Z',
    update_at: null,
    ...overrides,
  };
}

describe('buildAdminPermissionTree', () => {
  it('按 sort ASC、id ASC 构建多级权限树并保留管理端字段', () => {
    const rows = [
      makeRow({ id: 3, parent_id: 1, sort: 20, marks: 'btn' }),
      makeRow({ id: 2, parent_id: 1, sort: 10, route_path: '/roles' }),
      makeRow({ id: 1, parent_id: 0, sort: 5, icon: 'User' }),
      makeRow({ id: 4, parent_id: 0, sort: 1, marks: 'top' }),
      makeRow({ id: 5, parent_id: 2, sort: 0 }),
    ];

    const tree = buildAdminPermissionTree(rows);
    expect(tree.map((n) => n.id)).toEqual([4, 1]);
    expect(tree[0].marks).toBe('top');
    expect(tree[1].icon).toBe('User');
    expect(tree[1].children.map((n) => n.id)).toEqual([2, 3]);
    expect(tree[1].children[0].children.map((n) => n.id)).toEqual([5]);
    expect(tree[1].children[1].marks).toBe('btn');
  });

  it('兼容历史自引用、孤儿父节点与循环引用脏数据，不死循环', () => {
    const rows = [
      makeRow({ id: 41, parent_id: 41, sort: 1 }),
      makeRow({ id: 45, parent_id: 999, sort: 2 }),
      makeRow({ id: 50, parent_id: 51, sort: 3 }),
      makeRow({ id: 51, parent_id: 50, sort: 4 }),
    ];

    const tree = buildAdminPermissionTree(rows);
    expect(tree.map((n) => n.id)).toEqual([41, 45, 51]);
    expect(tree[2].children.map((n) => n.id)).toEqual([50]);
  });
});
