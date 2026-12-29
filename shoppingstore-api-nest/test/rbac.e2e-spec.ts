import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app-setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

interface UserRow {
  id: number;
  account: string;
  password: string;
  nick_name: string;
  avatar: string;
  telephone: string;
  email: string;
  is_del: boolean;
}

interface RoleRow {
  id: number;
  role_name: string;
  create_at: Date;
  update_at: Date | null;
  is_del: boolean;
  created_by: number | null;
  updated_by: number | null;
  deleted_by: number | null;
}

interface PermissionRow {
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
  create_at: Date;
  update_at: Date | null;
  is_del: boolean;
  created_by: number | null;
  updated_by: number | null;
  deleted_by: number | null;
}

interface UserRoleRow {
  id: number;
  user_id: number;
  role_id: number;
  is_del: boolean;
  deleted_by: number | null;
}

interface RolePermissionRow {
  id: number;
  role_id: number;
  permission_id: number;
  create_at: Date;
  is_del: boolean;
  created_by: number | null;
  deleted_by: number | null;
}

function getSqlText(sqlObj: unknown): string {
  if (typeof sqlObj === 'string') return sqlObj.replace(/\s+/g, ' ');
  if (Array.isArray(sqlObj)) return sqlObj.join(' ').replace(/\s+/g, ' ');
  if (sqlObj && typeof sqlObj === 'object' && 'strings' in sqlObj) {
    return ((sqlObj as { strings: string[] }).strings ?? [])
      .join(' ')
      .replace(/\s+/g, ' ');
  }
  return '';
}

function getSqlValues(sqlObj: unknown, rest: unknown[]): unknown[] {
  if (
    !Array.isArray(sqlObj) &&
    sqlObj &&
    typeof sqlObj === 'object' &&
    'values' in sqlObj &&
    Array.isArray((sqlObj as { values: unknown }).values)
  ) {
    return (sqlObj as { values: unknown[] }).values;
  }
  return rest;
}

describe('RBAC Management Module (e2e)', () => {
  let app: NestExpressApplication;
  let users: UserRow[];
  let roles: RoleRow[];
  let permissions: PermissionRow[];
  let userRoles: UserRoleRow[];
  let rolePermissions: RolePermissionRow[];
  let nextRoleId: number;
  let nextPermissionId: number;
  let nextRolePermId: number;
  let adminToken: string;
  let userRoleAssignerToken: string;
  let rolePermAssignerToken: string;
  let buyerToken: string;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', 'e2e-rbac-module-secret-at-least-32-chars');
    vi.stubEnv('JWT_EXPIRES_IN', '1h');
    vi.stubEnv('REDIS_URL', '');
    vi.stubEnv('CACHE_DRIVER', 'memory');
    vi.stubEnv('QUEUE_DRIVER', 'memory');

    nextRoleId = 10;
    nextPermissionId = 100;
    nextRolePermId = 1000;

    const passHash = await bcrypt.hash('Pass1234!', 4);
    const baseDate = new Date('2026-12-29T00:00:00.000Z');

    users = [
      {
        id: 1,
        account: 'superadmin',
        password: passHash,
        nick_name: '超管',
        avatar: '',
        telephone: '13800000001',
        email: 'admin@example.com',
        is_del: false,
      },
      {
        id: 2,
        account: 'buyer',
        password: passHash,
        nick_name: '买家',
        avatar: '',
        telephone: '13800000002',
        email: 'buyer@example.com',
        is_del: false,
      },
      {
        id: 3,
        account: 'user_role_ops',
        password: passHash,
        nick_name: '用户授权员',
        avatar: '',
        telephone: '13800000003',
        email: 'ops1@example.com',
        is_del: false,
      },
      {
        id: 4,
        account: 'role_perm_ops',
        password: passHash,
        nick_name: '角色授权员',
        avatar: '',
        telephone: '13800000004',
        email: 'ops2@example.com',
        is_del: false,
      },
    ];

    roles = [
      {
        id: 1,
        role_name: '超级管理员',
        create_at: baseDate,
        update_at: null,
        is_del: false,
        created_by: null,
        updated_by: null,
        deleted_by: null,
      },
      {
        id: 2,
        role_name: '普通买家',
        create_at: baseDate,
        update_at: null,
        is_del: false,
        created_by: null,
        updated_by: null,
        deleted_by: null,
      },
      {
        id: 3,
        role_name: '用户授权专员',
        create_at: baseDate,
        update_at: null,
        is_del: false,
        created_by: 1,
        updated_by: null,
        deleted_by: null,
      },
      {
        id: 4,
        role_name: '角色授权专员',
        create_at: baseDate,
        update_at: null,
        is_del: false,
        created_by: 1,
        updated_by: null,
        deleted_by: null,
      },
      {
        id: 5,
        role_name: '待删运营角色',
        create_at: baseDate,
        update_at: null,
        is_del: false,
        created_by: 1,
        updated_by: null,
        deleted_by: null,
      },
    ];

    const makePerm = (
      id: number,
      name: string,
      type: number,
      key: string,
      parentId = 0,
      sort = id,
    ): PermissionRow => ({
      id,
      permission_name: name,
      permission_type: type,
      permission_key: key,
      icon: type === 0 ? 'Setting' : null,
      route_path: type === 1 ? `/manager/${id}` : null,
      component_path: type === 1 ? `/views/${id}` : null,
      parent_id: parentId,
      sort,
      marks: `${name}说明`,
      create_at: baseDate,
      update_at: null,
      is_del: false,
      created_by: 1,
      updated_by: null,
      deleted_by: null,
    });

    permissions = [
      makePerm(1, '系统权限目录', 0, 'rbac:menu', 0, 1),
      makePerm(2, '角色列表', 1, 'roleInfo:getListByPage', 1, 2),
      makePerm(3, '新增角色', 2, 'roleInfo:add', 2, 3),
      makePerm(4, '编辑角色', 2, 'roleInfo:update', 2, 4),
      makePerm(5, '删除角色', 2, 'roleInfo:deleteById', 2, 5),
      makePerm(6, '角色授权', 2, 'rolePermissionInfo:savePermission', 2, 6),
      makePerm(7, '权限列表', 1, 'permissionInfo:getPermissionTreeData', 1, 7),
      makePerm(8, '新增权限', 2, 'permissionInfo:add', 7, 8),
      makePerm(9, '编辑权限', 2, 'permissionInfo:update', 7, 9),
      makePerm(10, '删除权限', 2, 'permissionInfo:deleteById', 7, 10),
      makePerm(11, '分配用户角色', 2, 'userRoleInfo:saveRoleData', 1, 11),
      makePerm(12, '普通业务按钮', 2, 'demo:action', 1, 12),
      // 模拟历史库自引用脏数据节点（id === parent_id）
      makePerm(41, '历史自引用首页', 1, 'firstPage:getListByPage', 41, 41),
      makePerm(45, '历史重复首页', 1, 'firstPage:getListByPage', 999, 45),
    ];

    userRoles = [
      { id: 1, user_id: 1, role_id: 1, is_del: false, deleted_by: null },
      { id: 2, user_id: 2, role_id: 2, is_del: false, deleted_by: null },
      { id: 3, user_id: 3, role_id: 3, is_del: false, deleted_by: null },
      { id: 4, user_id: 4, role_id: 4, is_del: false, deleted_by: null },
      { id: 5, user_id: 2, role_id: 5, is_del: false, deleted_by: null },
    ];

    rolePermissions = [
      // 超管角色 1 拥有 1..12
      ...Array.from({ length: 12 }, (_, idx) => ({
        id: idx + 1,
        role_id: 1,
        permission_id: idx + 1,
        create_at: baseDate,
        is_del: false,
        created_by: 1,
        deleted_by: null,
      })),
      // 用户授权专员角色 3 仅拥有 userRoleInfo:saveRoleData (11)
      {
        id: 20,
        role_id: 3,
        permission_id: 11,
        create_at: baseDate,
        is_del: false,
        created_by: 1,
        deleted_by: null,
      },
      // 角色授权专员角色 4 仅拥有 rolePermissionInfo:savePermission (6)
      {
        id: 21,
        role_id: 4,
        permission_id: 6,
        create_at: baseDate,
        is_del: false,
        created_by: 1,
        deleted_by: null,
      },
      // 待删运营角色 5 绑定 12（含一条历史重复行测试去重）
      {
        id: 22,
        role_id: 5,
        permission_id: 12,
        create_at: baseDate,
        is_del: false,
        created_by: 1,
        deleted_by: null,
      },
      {
        id: 23,
        role_id: 5,
        permission_id: 12,
        create_at: baseDate,
        is_del: false,
        created_by: 1,
        deleted_by: null,
      },
    ];

    const prismaMock = {
      $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> =>
        fn(prismaMock),
      $queryRaw: async (sqlObj: unknown, ...rest: unknown[]) => {
        const sql = getSqlText(sqlObj);
        const values = getSqlValues(sqlObj, rest);

        if (sql.includes('FROM user_info') && sql.includes('LIMIT 1')) {
          const minUser = [...users].sort((a, b) => a.id - b.id)[0];
          return minUser ? [{ id: minUser.id }] : [];
        }
        if (sql.includes('FROM role_info') && sql.includes('LIMIT 1')) {
          const minRole = [...roles].sort((a, b) => a.id - b.id)[0];
          return minRole ? [{ id: minRole.id }] : [];
        }
        if (sql.includes('FROM permission_info') && sql.includes('LIMIT 1')) {
          const minPerm = [...permissions].sort((a, b) => a.id - b.id)[0];
          return minPerm ? [{ id: minPerm.id }] : [];
        }
        if (sql.includes('FROM user_info WHERE id =')) {
          const id = Number(values[0]);
          const found = users.find((u) => u.id === id && !u.is_del);
          return found ? [{ id: found.id }] : [];
        }
        if (sql.includes('FROM role_info WHERE id IN')) {
          const idSet = new Set(values.map(Number));
          return roles
            .filter((r) => !r.is_del && idSet.has(r.id))
            .sort((a, b) => a.id - b.id)
            .map((r) => ({ id: r.id }));
        }
        if (sql.includes('FROM role_info WHERE id =')) {
          const id = Number(values[0]);
          const found = roles.find((r) => r.id === id && !r.is_del);
          return found ? [{ id: found.id }] : [];
        }
        if (
          sql.includes('FROM permission_info') &&
          sql.includes('id IN (')
        ) {
          const ids = new Set(
            values
              .filter((v) => typeof v === 'number')
              .map(Number),
          );
          const keys = new Set(
            values
              .filter((v) => typeof v === 'string')
              .map((v) => v.toLowerCase()),
          );
          return permissions
            .filter(
              (p) =>
                !p.is_del &&
                (ids.has(p.id) || keys.has(p.permission_key.toLowerCase())),
            )
            .sort((a, b) => a.id - b.id)
            .map((p) => ({
              id: p.id,
              permission_name: p.permission_name,
              permission_key: p.permission_key,
              permission_type: p.permission_type,
            }));
        }
        if (
          sql.includes('FROM permission_info') &&
          sql.includes('permission_key IN')
        ) {
          const hasIdCond = sql.includes('id =');
          const targetId = hasIdCond ? Number(values[0]) : -1;
          const keySet = new Set(
            (hasIdCond ? values.slice(1) : values).map((v) =>
              String(v).toLowerCase(),
            ),
          );
          return permissions
            .filter(
              (p) =>
                !p.is_del &&
                (p.id === targetId ||
                  keySet.has(p.permission_key.toLowerCase())),
            )
            .sort((a, b) => a.id - b.id)
            .map((p) => ({
              id: p.id,
              permission_name: p.permission_name,
              permission_key: p.permission_key,
              permission_type: p.permission_type,
            }));
        }
        if (
          sql.includes('FROM permission_info') &&
          sql.includes('ORDER BY id ASC') &&
          !sql.includes('WHERE')
        ) {
          return permissions
            .slice()
            .sort((a, b) => a.id - b.id)
            .map((p) => ({
              id: p.id,
              parent_id: p.parent_id,
              permission_key: p.permission_key,
              is_del: p.is_del,
            }));
        }
        if (
          sql.includes('FROM permission_info') &&
          sql.includes('WHERE is_del = 0')
        ) {
          return permissions
            .filter((p) => !p.is_del)
            .sort((a, b) => a.id - b.id)
            .map((p) => ({
              id: p.id,
              parent_id: p.parent_id,
              permission_key: p.permission_key,
            }));
        }
        if (sql.includes('FROM permission_info WHERE id =')) {
          const id = Number(values[0]);
          const found = permissions.find((p) => p.id === id && !p.is_del);
          return found
            ? [{ id: found.id, permission_key: found.permission_key }]
            : [];
        }
        return [];
      },
      user_info: {
        findFirst: async ({
          where,
        }: {
          where: { id?: number; account?: string; is_del?: boolean };
        }) => {
          return (
            users.find((u) => {
              if (where.id !== undefined && u.id !== where.id) return false;
              if (where.account !== undefined && u.account !== where.account)
                return false;
              if (where.is_del !== undefined && u.is_del !== where.is_del)
                return false;
              return true;
            }) ?? null
          );
        },
      },
      user_role_info: {
        findMany: async ({
          where,
        }: {
          where: {
            user_id?: number;
            is_del?: boolean;
            role_info?: { is_del?: boolean };
          };
        }) => {
          const matched = userRoles.filter((ur) => {
            if (where.user_id !== undefined && ur.user_id !== where.user_id)
              return false;
            if (where.is_del !== undefined && ur.is_del !== where.is_del)
              return false;
            const role = roles.find((r) => r.id === ur.role_id);
            if (!role) return false;
            if (
              where.role_info?.is_del !== undefined &&
              role.is_del !== where.role_info.is_del
            )
              return false;
            return true;
          });

          return matched.map((ur) => {
            const role = roles.find((r) => r.id === ur.role_id)!;
            const rps = rolePermissions
              .filter((rp) => rp.role_id === role.id && !rp.is_del)
              .map((rp) => ({
                permission_id: rp.permission_id,
                permission_info:
                  permissions.find(
                    (p) => p.id === rp.permission_id && !p.is_del,
                  ) ?? null,
              }))
              .filter((rp) => rp.permission_info !== null);

            return {
              ...ur,
              role_info: {
                ...role,
                role_permission_info: rps,
              },
            };
          });
        },
        updateMany: async ({
          where,
          data,
        }: {
          where: { role_id?: number; is_del?: boolean };
          data: { is_del?: boolean; deleted_by?: number };
        }) => {
          let count = 0;
          for (const ur of userRoles) {
            if (where.role_id !== undefined && ur.role_id !== where.role_id)
              continue;
            if (where.is_del !== undefined && ur.is_del !== where.is_del)
              continue;
            if (data.is_del !== undefined) ur.is_del = data.is_del;
            if (data.deleted_by !== undefined) ur.deleted_by = data.deleted_by;
            count += 1;
          }
          return { count };
        },
      },
      role_info: {
        count: async ({
          where,
        }: {
          where: { is_del?: boolean; role_name?: { contains?: string } };
        }) =>
          roles.filter((r) => {
            if (where.is_del !== undefined && r.is_del !== where.is_del)
              return false;
            if (
              where.role_name?.contains &&
              !r.role_name
                .toLowerCase()
                .includes(where.role_name.contains.toLowerCase())
            )
              return false;
            return true;
          }).length,
        findMany: async ({
          where,
          skip = 0,
          take,
        }: {
          where: { is_del?: boolean; role_name?: { contains?: string } };
          skip?: number;
          take?: number;
        }) => {
          const filtered = roles
            .filter((r) => {
              if (where.is_del !== undefined && r.is_del !== where.is_del)
                return false;
              if (
                where.role_name?.contains &&
                !r.role_name
                  .toLowerCase()
                  .includes(where.role_name.contains.toLowerCase())
              )
                return false;
              return true;
            })
            .sort((a, b) => a.id - b.id);
          return take !== undefined
            ? filtered.slice(skip, skip + take)
            : filtered.slice(skip);
        },
        findFirst: async ({
          where,
        }: {
          where: {
            id?: number | { not?: number };
            role_name?: string;
            is_del?: boolean;
          };
        }) => {
          return (
            roles.find((r) => {
              if (typeof where.id === 'number' && r.id !== where.id)
                return false;
              if (
                typeof where.id === 'object' &&
                where.id.not !== undefined &&
                r.id === where.id.not
              )
                return false;
              if (
                where.role_name !== undefined &&
                r.role_name.toLowerCase() !== where.role_name.toLowerCase()
              )
                return false;
              if (where.is_del !== undefined && r.is_del !== where.is_del)
                return false;
              return true;
            }) ?? null
          );
        },
        create: async ({
          data,
        }: {
          data: {
            role_name: string;
            create_at: Date;
            is_del: boolean;
            created_by: number;
          };
        }) => {
          const row: RoleRow = {
            id: nextRoleId++,
            role_name: data.role_name,
            create_at: data.create_at,
            update_at: null,
            is_del: data.is_del,
            created_by: data.created_by,
            updated_by: null,
            deleted_by: null,
          };
          roles.push(row);
          return row;
        },
        updateMany: async ({
          where,
          data,
        }: {
          where: { id: number; is_del?: boolean };
          data: {
            role_name?: string;
            updated_by?: number;
            is_del?: boolean;
            deleted_by?: number;
          };
        }) => {
          let count = 0;
          for (const r of roles) {
            if (r.id !== where.id) continue;
            if (where.is_del !== undefined && r.is_del !== where.is_del)
              continue;
            if (data.role_name !== undefined) r.role_name = data.role_name;
            if (data.updated_by !== undefined) {
              r.updated_by = data.updated_by;
              r.update_at = new Date();
            }
            if (data.is_del !== undefined) r.is_del = data.is_del;
            if (data.deleted_by !== undefined) r.deleted_by = data.deleted_by;
            count += 1;
          }
          return { count };
        },
      },
      role_permission_info: {
        findFirst: async ({
          where,
        }: {
          where: {
            permission_id?: number;
            is_del?: boolean;
            role_info?: { is_del?: boolean };
          };
        }) => {
          return (
            rolePermissions.find((rp) => {
              if (
                where.permission_id !== undefined &&
                rp.permission_id !== where.permission_id
              )
                return false;
              if (where.is_del !== undefined && rp.is_del !== where.is_del)
                return false;
              if (where.role_info?.is_del !== undefined) {
                const role = roles.find((r) => r.id === rp.role_id);
                if (!role || role.is_del !== where.role_info.is_del)
                  return false;
              }
              return true;
            }) ?? null
          );
        },
        findMany: async ({
          where,
        }: {
          where: {
            role_id?: number | { in?: number[] };
            is_del?: boolean;
            permission_info?: { is_del?: boolean; permission_key?: string };
          };
        }) => {
          return rolePermissions
            .filter((rp) => {
              if (
                typeof where.role_id === 'number' &&
                rp.role_id !== where.role_id
              )
                return false;
              if (
                typeof where.role_id === 'object' &&
                where.role_id.in &&
                !where.role_id.in.includes(rp.role_id)
              )
                return false;
              if (where.is_del !== undefined && rp.is_del !== where.is_del)
                return false;
              if (where.permission_info) {
                const perm = permissions.find((p) => p.id === rp.permission_id);
                if (!perm) return false;
                if (
                  where.permission_info.is_del !== undefined &&
                  perm.is_del !== where.permission_info.is_del
                )
                  return false;
                if (
                  where.permission_info.permission_key !== undefined &&
                  perm.permission_key.toLowerCase() !==
                    where.permission_info.permission_key.toLowerCase()
                )
                  return false;
              }
              return true;
            })
            .sort((a, b) => a.permission_id - b.permission_id || a.id - b.id)
            .map((rp) => ({
              ...rp,
              permission_info:
                permissions.find((p) => p.id === rp.permission_id) ?? null,
            }));
        },
        updateMany: async ({
          where,
          data,
        }: {
          where: {
            id?: { in?: number[] };
            role_id?: number;
            permission_id?: number;
            is_del?: boolean;
          };
          data: { is_del?: boolean; deleted_by?: number };
        }) => {
          let count = 0;
          for (const rp of rolePermissions) {
            if (where.id?.in && !where.id.in.includes(rp.id)) continue;
            if (where.role_id !== undefined && rp.role_id !== where.role_id)
              continue;
            if (
              where.permission_id !== undefined &&
              rp.permission_id !== where.permission_id
            )
              continue;
            if (where.is_del !== undefined && rp.is_del !== where.is_del)
              continue;
            if (data.is_del !== undefined) rp.is_del = data.is_del;
            if (data.deleted_by !== undefined) rp.deleted_by = data.deleted_by;
            count += 1;
          }
          return { count };
        },
        createMany: async ({
          data,
        }: {
          data: Array<{
            role_id: number;
            permission_id: number;
            create_at: Date;
            is_del: boolean;
            created_by: number;
          }>;
        }) => {
          for (const item of data) {
            rolePermissions.push({
              id: nextRolePermId++,
              role_id: item.role_id,
              permission_id: item.permission_id,
              create_at: item.create_at,
              is_del: item.is_del,
              created_by: item.created_by,
              deleted_by: null,
            });
          }
          return { count: data.length };
        },
      },
      permission_info: {
        findMany: async ({ where }: { where: { is_del?: boolean } }) =>
          permissions
            .filter((p) =>
              where.is_del !== undefined ? p.is_del === where.is_del : true,
            )
            .sort((a, b) => a.sort - b.sort || a.id - b.id),
        findFirst: async ({
          where,
        }: {
          where: {
            id?: number | { not?: number };
            permission_key?: string;
            is_del?: boolean;
          };
        }) =>
          permissions.find((p) => {
            if (typeof where.id === 'number' && p.id !== where.id) return false;
            if (
              typeof where.id === 'object' &&
              where.id.not !== undefined &&
              p.id === where.id.not
            )
              return false;
            if (
              where.permission_key !== undefined &&
              p.permission_key.toLowerCase() !==
                where.permission_key.toLowerCase()
            )
              return false;
            if (where.is_del !== undefined && p.is_del !== where.is_del)
              return false;
            return true;
          }) ?? null,
        count: async ({
          where,
        }: {
          where: {
            parent_id?: number;
            is_del?: boolean;
            id?: { not?: number };
          };
        }) =>
          permissions.filter((p) => {
            if (
              where.parent_id !== undefined &&
              p.parent_id !== where.parent_id
            )
              return false;
            if (where.is_del !== undefined && p.is_del !== where.is_del)
              return false;
            if (where.id?.not !== undefined && p.id === where.id.not)
              return false;
            return true;
          }).length,
        create: async ({
          data,
        }: {
          data: Omit<PermissionRow, 'id' | 'update_at' | 'updated_by' | 'deleted_by'>;
        }) => {
          const row: PermissionRow = {
            id: nextPermissionId++,
            ...data,
            update_at: null,
            updated_by: null,
            deleted_by: null,
          };
          permissions.push(row);
          return row;
        },
        updateMany: async ({
          where,
          data,
        }: {
          where: { id: number; is_del?: boolean };
          data: Partial<PermissionRow>;
        }) => {
          let count = 0;
          for (const p of permissions) {
            if (p.id !== where.id) continue;
            if (where.is_del !== undefined && p.is_del !== where.is_del)
              continue;
            Object.assign(p, data);
            if (data.updated_by !== undefined) {
              p.update_at = new Date();
            }
            count += 1;
          }
          return { count };
        },
      },
    };

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();

    const loginAs = async (account: string): Promise<string> => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ account, password: 'Pass1234!' })
        .expect(200);
      return res.body.data.accessToken as string;
    };

    [adminToken, buyerToken, userRoleAssignerToken, rolePermAssignerToken] =
      await Promise.all([
        loginAs('superadmin'),
        loginAs('buyer'),
        loginAs('user_role_ops'),
        loginAs('role_perm_ops'),
      ]);
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllEnvs();
  });

  describe('角色管理 CRUD 与防自锁', () => {
    it('未登录返回 401，普通买家返回 403，OR 权限放行 userRoleInfo:saveRoleData 访问 /admin/roles/all', async () => {
      await request(app.getHttpServer()).get('/admin/roles').expect(401);
      await request(app.getHttpServer())
        .get('/admin/roles')
        .set('Authorization', `Bearer ${buyerToken}`)
        .expect(403);
      await request(app.getHttpServer())
        .get('/admin/roles/all')
        .set('Authorization', `Bearer ${buyerToken}`)
        .expect(403);

      // 用户授权专员没有 roleInfo:getListByPage，但有 userRoleInfo:saveRoleData，允许拉取全量角色下拉
      await request(app.getHttpServer())
        .get('/admin/roles')
        .set('Authorization', `Bearer ${userRoleAssignerToken}`)
        .expect(403);
      const allRes = await request(app.getHttpServer())
        .get('/admin/roles/all')
        .set('Authorization', `Bearer ${userRoleAssignerToken}`)
        .expect(200);
      expect(allRes.body.data.map((r: { id: number }) => r.id)).toEqual([
        1, 2, 3, 4, 5,
      ]);
    });

    it('支持分页搜索、详情、新增、重名 409、编辑与空体 400', async () => {
      const pageRes = await request(app.getHttpServer())
        .get('/admin/roles')
        .query({ role_name: '专员', page: 1, pageSize: 10 })
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(pageRes.body.data.total).toBe(2);

      const createdRes = await request(app.getHttpServer())
        .post('/admin/roles')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ role_name: '  审核管理员  ' })
        .expect(201);
      const newRoleId = createdRes.body.data.id as number;
      expect(createdRes.body.data.role_name).toBe('审核管理员');

      // 重名冲突 409
      await request(app.getHttpServer())
        .post('/admin/roles')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ role_name: '审核管理员' })
        .expect(409);

      // 空 PATCH 400
      await request(app.getHttpServer())
        .patch(`/admin/roles/${newRoleId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({})
        .expect(400);

      // 重命名为已有角色 409
      await request(app.getHttpServer())
        .patch(`/admin/roles/${newRoleId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ role_name: '超级管理员' })
        .expect(409);

      // 正常编辑 + 详情验证
      await request(app.getHttpServer())
        .patch(`/admin/roles/${newRoleId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ role_name: '内容审核员' })
        .expect(200);

      const detailRes = await request(app.getHttpServer())
        .get(`/admin/roles/${newRoleId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(detailRes.body.data.role_name).toBe('内容审核员');

      await request(app.getHttpServer())
        .get('/admin/roles/99999')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404);
    });

    it('删除角色：拦截默认买家角色 id=2 与超管自锁角色 id=1；正常删角色级联软删用户绑定与权限绑定', async () => {
      await request(app.getHttpServer())
        .delete('/admin/roles/2')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(409);

      await request(app.getHttpServer())
        .delete('/admin/roles/1')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(409);

      // 角色 5 绑定了买家(user 2)与权限 12，选项 B 允许直接软删并级联清理
      const delRes = await request(app.getHttpServer())
        .delete('/admin/roles/5')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(delRes.body.data).toEqual({ id: 5, deleted: true });

      expect(
        userRoles.filter((ur) => ur.role_id === 5).every((ur) => ur.is_del),
      ).toBe(true);
      expect(
        rolePermissions
          .filter((rp) => rp.role_id === 5)
          .every((rp) => rp.is_del),
      ).toBe(true);

      // 再次删除返回 404
      await request(app.getHttpServer())
        .delete('/admin/roles/5')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404);

      // 买家 /auth/me 即时失去角色 5 带来的 demo:action 权限
      const meRes = await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', `Bearer ${buyerToken}`)
        .expect(200);
      expect(meRes.body.data.permissionKeys).not.toContain('demo:action');
    });
  });

  describe('角色权限分配与实时生效', () => {
    it('支持查询去重后的权限绑定、差量替换、无效权限 400、防自锁 409 与即时生效', async () => {
      const getRes = await request(app.getHttpServer())
        .get('/admin/roles/5/permissions')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      // 历史两条重复绑定自动去重
      expect(getRes.body.data.permission_ids).toEqual([12]);

      // 无效权限 ID 返回 400
      await request(app.getHttpServer())
        .put('/admin/roles/5/permissions')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ permission_ids: [12, 99999] })
        .expect(400);

      // 超管移除自己角色 1 的 rolePermissionInfo:savePermission -> 409 防自锁
      await request(app.getHttpServer())
        .put('/admin/roles/1/permissions')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ permission_ids: [1, 2, 3] })
        .expect(409);

      // 正常替换角色 5 权限（重复 ID 自动去重）并赋予 roleInfo:getListByPage(2)
      const putRes = await request(app.getHttpServer())
        .put('/admin/roles/5/permissions')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ permission_ids: [2, 12, 2] })
        .expect(200);
      expect(putRes.body.data.permission_ids).toEqual([2, 12]);

      // 持有角色 5 的买家即时获得 GET /admin/roles 访问权
      await request(app.getHttpServer())
        .get('/admin/roles')
        .set('Authorization', `Bearer ${buyerToken}`)
        .expect(200);

      // 清空角色 5 权限后，买家即时失去访问权（403）
      await request(app.getHttpServer())
        .put('/admin/roles/5/permissions')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ permission_ids: [] })
        .expect(200);
      await request(app.getHttpServer())
        .get('/admin/roles')
        .set('Authorization', `Bearer ${buyerToken}`)
        .expect(403);
    });
  });

  describe('权限树与权限管理 CRUD', () => {
    it('OR 权限放行 rolePermissionInfo:savePermission 拉取权限树，支持新增、父级防环、历史重复兼容与级联软删', async () => {
      // 角色授权专员没有 permissionInfo:getPermissionTreeData，但有 rolePermissionInfo:savePermission
      const treeRes = await request(app.getHttpServer())
        .get('/admin/permissions/tree')
        .set('Authorization', `Bearer ${rolePermAssignerToken}`)
        .expect(200);
      expect(Array.isArray(treeRes.body.data)).toBe(true);
      expect(treeRes.body.data[0].id).toBe(1);
      expect(treeRes.body.data[0].children.length).toBeGreaterThan(0);

      // 无权用户访问树与详情返回 403
      await request(app.getHttpServer())
        .get('/admin/permissions/tree')
        .set('Authorization', `Bearer ${buyerToken}`)
        .expect(403);
      await request(app.getHttpServer())
        .get('/admin/permissions/1')
        .set('Authorization', `Bearer ${buyerToken}`)
        .expect(403);

      // 查询单个权限详情：200 / 400 / 404
      const permDetailRes = await request(app.getHttpServer())
        .get('/admin/permissions/1')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(permDetailRes.body.data).toMatchObject({
        id: 1,
        permission_name: '系统权限目录',
        permission_key: 'rbac:menu',
      });
      await request(app.getHttpServer())
        .get('/admin/permissions/not-an-int')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
      await request(app.getHttpServer())
        .get('/admin/permissions/99999')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404);

      // 非法 permission_type 返回 400
      await request(app.getHttpServer())
        .post('/admin/permissions')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          permission_name: '非法类型',
          permission_type: 9,
          permission_key: 'bad:type',
        })
        .expect(400);

      // 不存在的 parent_id 返回 400
      await request(app.getHttpServer())
        .post('/admin/permissions')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          permission_name: '孤儿按钮',
          permission_type: 2,
          permission_key: 'orphan:btn',
          parent_id: 99999,
        })
        .expect(400);

      // 重复 permission_key 返回 409
      await request(app.getHttpServer())
        .post('/admin/permissions')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          permission_name: '重复键',
          permission_type: 2,
          permission_key: 'roleInfo:add',
        })
        .expect(409);

      // 新增目录 -> 子页面 -> 测试把父目录挂到子页面防环 400
      const rootRes = await request(app.getHttpServer())
        .post('/admin/permissions')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          permission_name: '测试目录',
          permission_type: 0,
          permission_key: 'test:dir',
          parent_id: null,
          sort: 50,
          icon: 'Folder',
        })
        .expect(201);
      const dirId = rootRes.body.data.id as number;
      expect(rootRes.body.data.parent_id).toBe(0);

      const childRes = await request(app.getHttpServer())
        .post('/admin/permissions')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          permission_name: '测试页面',
          permission_type: 1,
          permission_key: 'test:page',
          parent_id: dirId,
          route_path: '/test',
          component_path: '/views/Test',
        })
        .expect(201);
      const childId = childRes.body.data.id as number;

      // 形成环返回 400
      await request(app.getHttpServer())
        .patch(`/admin/permissions/${dirId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ parent_id: childId })
        .expect(400);

      // 有子权限时删除父权限返回 409
      await request(app.getHttpServer())
        .delete(`/admin/permissions/${dirId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(409);

      // 历史重复 key 节点（41）仅改 marks 不受历史重复阻塞，且自引用脏节点（41）可直接删除清理
      await request(app.getHttpServer())
        .patch('/admin/permissions/41')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ marks: '准备清理', parent_id: 0 })
        .expect(200);
      await request(app.getHttpServer())
        .delete('/admin/permissions/41')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      // 超管修改/删除自身依赖的受保护权限返回 409 防自锁
      await request(app.getHttpServer())
        .patch('/admin/permissions/9')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ permission_key: 'permissionInfo:hacked' })
        .expect(409);
      await request(app.getHttpServer())
        .delete('/admin/permissions/10')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(409);

      // 先删子权限，再删父权限成功
      await request(app.getHttpServer())
        .delete(`/admin/permissions/${childId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      await request(app.getHttpServer())
        .delete(`/admin/permissions/${dirId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      // 权限隔离：仅有 permissionInfo:update、无 rolePermissionInfo:savePermission 的操作者，
      // 试图修改已绑定角色的权限标识(12)必须被 403 拦截，防止越权提权
      const nowDate = new Date('2026-12-29T00:00:00Z');
      roles.push({
        id: 20,
        role_name: '仅改权限角色',
        create_at: nowDate,
        update_at: null,
        is_del: false,
        created_by: 1,
        updated_by: null,
        deleted_by: null,
      });
      users.push({
        id: 20,
        account: 'perm_editor_only',
        password: users[0].password,
        nick_name: '仅改权限管理员',
        avatar: '',
        telephone: '',
        email: '',
        is_del: false,
      });
      userRoles.push({
        id: 99,
        user_id: 20,
        role_id: 20,
        create_at: nowDate,
        is_del: false,
        created_by: 1,
        deleted_by: null,
      });
      rolePermissions.push({
        id: 99,
        role_id: 20,
        permission_id: 9, // permissionInfo:update
        create_at: nowDate,
        is_del: false,
        created_by: 1,
        deleted_by: null,
      });
      const permEditorLogin = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ account: 'perm_editor_only', password: 'Pass1234!' })
        .expect(200);
      const permEditorToken = permEditorLogin.body.data.accessToken as string;
      await request(app.getHttpServer())
        .patch('/admin/permissions/12')
        .set('Authorization', `Bearer ${permEditorToken}`)
        .send({ permission_key: 'rolePermissionInfo:savePermission' })
        .expect(403);

      // 删除普通业务按钮(12)级联清理 role_permission_info
      await request(app.getHttpServer())
        .delete('/admin/permissions/12')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(
        rolePermissions
          .filter((rp) => rp.permission_id === 12)
          .every((rp) => rp.is_del),
      ).toBe(true);
    });
  });
});
