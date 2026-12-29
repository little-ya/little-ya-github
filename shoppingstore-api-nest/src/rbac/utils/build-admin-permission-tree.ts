import {
  buildPermissionTree,
  type GenericPermissionTreeNode,
} from '../../auth/utils/build-permission-tree.js';

export interface AdminPermissionRow {
  id: number;
  permission_name: string;
  permission_type: number;
  permission_key: string;
  icon: string | null;
  route_path: string | null;
  component_path: string | null;
  parent_id: number;
  sort: number;
  marks: string | null;
  create_at: string;
  update_at: string | null;
}

export type AdminPermissionTreeNode =
  GenericPermissionTreeNode<AdminPermissionRow>;

export function buildAdminPermissionTree(
  rows: AdminPermissionRow[],
): AdminPermissionTreeNode[] {
  return buildPermissionTree(rows);
}
