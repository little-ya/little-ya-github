import {
  buildClassificationTree,
  collectDescendantClassificationIds,
  type ClassificationRow,
} from './build-classification-tree.js';

function row(
  id: number,
  product_type: string,
  parent_id: number | null,
  sort = 0,
): ClassificationRow {
  return {
    id,
    product_type,
    parent_id,
    sort,
    create_at: new Date('2024-01-01T00:00:00Z'),
    update_at: null,
  };
}

describe('buildClassificationTree', () => {
  it('builds nested tree sorted by sort ASC then id ASC, handling null and 0 roots', () => {
    const tree = buildClassificationTree([
      row(2, '服饰', null, 2),
      row(1, '数码', 0, 1),
      row(4, '手机', 1, 2),
      row(3, '笔记本', 1, 1),
      row(5, '上衣', 2, 0),
    ]);

    expect(tree.map((n) => n.id)).toEqual([1, 2]);
    expect(tree[0].children.map((n) => n.id)).toEqual([3, 4]);
    expect(tree[1].children.map((n) => n.id)).toEqual([5]);
    expect(tree[0].create_at).toBe('2024-01-01T00:00:00.000Z');
  });

  it('promotes orphan nodes and breaks cycles safely without infinite recursion', () => {
    const tree = buildClassificationTree([
      row(10, '孤儿分类', 999, 1),
      row(20, '环A', 21, 1),
      row(21, '环B', 20, 2),
      row(30, '自引用', 30, 3),
    ]);

    const ids = new Set<number>();
    const walk = (nodes: typeof tree) => {
      for (const n of nodes) {
        ids.add(n.id);
        walk(n.children);
      }
    };
    walk(tree);

    expect(ids).toEqual(new Set([10, 20, 21, 30]));
    expect(tree.map((n) => n.id)).toContain(10);
    expect(tree.map((n) => n.id)).toContain(30);
  });

  it('collects target classification id plus all active descendants', () => {
    const rows = [
      row(1, '数码', null),
      row(2, '手机', 1),
      row(3, '安卓手机', 2),
      row(4, '服饰', null),
    ];

    expect(collectDescendantClassificationIds(rows, 1)).toEqual([1, 2, 3]);
    expect(collectDescendantClassificationIds(rows, 2)).toEqual([2, 3]);
    expect(collectDescendantClassificationIds(rows, 999)).toEqual([]);
  });
});
