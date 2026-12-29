export const DEFAULT_BUYER_ROLE_ID = 2;
export const MAX_ASSIGNABLE_PERMISSIONS = 500;
export const PERMISSION_TYPES = [0, 1, 2] as const;

export type PermissionTypeValue = (typeof PERMISSION_TYPES)[number];

export const ROLE_ALL_ALLOWED_PERMISSIONS = [
  'roleInfo:getListByPage',
  'userRoleInfo:saveRoleData',
] as const;

export const PERMISSION_TREE_ALLOWED_PERMISSIONS = [
  'permissionInfo:getPermissionTreeData',
  'rolePermissionInfo:savePermission',
] as const;

export const ROLE_DELETE_PROTECTED_KEYS = [
  'roleInfo:deleteById',
  'rolePermissionInfo:savePermission',
] as const;

export const ROLE_ASSIGN_PROTECTED_KEY = 'rolePermissionInfo:savePermission';

export const PERMISSION_DELETE_PROTECTED_KEYS = [
  'permissionInfo:deleteById',
  'rolePermissionInfo:savePermission',
] as const;

export const PERMISSION_UPDATE_PROTECTED_KEYS = [
  'permissionInfo:update',
  'rolePermissionInfo:savePermission',
] as const;
