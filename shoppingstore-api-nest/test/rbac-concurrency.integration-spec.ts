import 'dotenv/config';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { AuthModule } from '../src/auth/auth.module.js';
import { AuthService } from '../src/auth/auth.service.js';
import { parseLocalDatabaseUrl } from '../src/prisma/database-url.js';
import { PrismaModule } from '../src/prisma/prisma.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { RbacModule } from '../src/rbac/rbac.module.js';
import { PermissionService } from '../src/rbac/services/permission.service.js';
import { RoleService } from '../src/rbac/services/role.service.js';

function resolveIsolatedTestDatabaseUrl(): string {
  const testDbUrl = process.env.CONCURRENCY_TEST_DATABASE_URL?.trim();
  if (!testDbUrl) {
    throw new Error(
      'CONCURRENCY_TEST_DATABASE_URL 未配置：为防止并发测试误触应用库，必须在 .env 中配置独立隔离测试库',
    );
  }

  const parsedTestUrl = parseLocalDatabaseUrl(testDbUrl);
  const testDbName = decodeURIComponent(
    parsedTestUrl.pathname.replace(/^\//, ''),
  )
    .trim()
    .toLowerCase();
  if (!testDbName || testDbName === 'shopping_store') {
    throw new Error(
      'CONCURRENCY_TEST_DATABASE_URL 必须指定有效的独立测试库名（禁止为空或指向应用库 shopping_store）',
    );
  }

  const appDbUrl = process.env.DATABASE_URL?.trim();
  if (appDbUrl) {
    const parsedAppUrl = parseLocalDatabaseUrl(appDbUrl);
    const appDbName = decodeURIComponent(
      parsedAppUrl.pathname.replace(/^\//, ''),
    )
      .trim()
      .toLowerCase();
    if (testDbName === appDbName) {
      throw new Error(
        `CONCURRENCY_TEST_DATABASE_URL (${testDbName}) 不能与 DATABASE_URL (${appDbName}) 指向同一个数据库`,
      );
    }
  }

  return testDbUrl;
}

/**
 * 真实 MySQL InnoDB RBAC 模块并发集成测试：
 * 1. 10 并发创建同名角色（含大小写变体）仅 1 个成功、其余 409
 * 2. 10 并发创建同 permission_key（含大小写变体）仅 1 个成功、其余 409
 * 3. 并发互设父权限（A->B 与 B->A）无死锁且提交后树无环
 * 4. 并发挂接子权限与删除父权限严格互斥，无孤儿有效子节点
 * 5. 并发替换角色权限与删除目标权限严格互斥，无重复有效绑定且最终一致
 */
describe('RBAC Concurrency Integration (Real MySQL InnoDB)', () => {
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let authService: AuthService;
  let roleService: RoleService;
  let permissionService: PermissionService;

  const createdUserIds: number[] = [];
  const createdRoleIds: number[] = [];
  const createdPermissionIds: number[] = [];

  beforeAll(async () => {
    const testDbUrl = resolveIsolatedTestDatabaseUrl();

    moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              DATABASE_URL: testDbUrl,
              JWT_SECRET: 'concurrency-test-rbac-module-secret-32chars',
              JWT_EXPIRES_IN: '1h',
            }),
          ],
        }),
        PrismaModule,
        AuthModule,
        RbacModule,
      ],
    }).compile();

    prisma = moduleRef.get(PrismaService);
    authService = moduleRef.get(AuthService);
    roleService = moduleRef.get(RoleService);
    permissionService = moduleRef.get(PermissionService);
  });

  afterAll(async () => {
    try {
      if (prisma) {
        if (createdRoleIds.length > 0) {
          await prisma.role_permission_info.deleteMany({
            where: { role_id: { in: createdRoleIds } },
          });
          await prisma.user_role_info.deleteMany({
            where: { role_id: { in: createdRoleIds } },
          });
          await prisma.role_info.deleteMany({
            where: { id: { in: createdRoleIds } },
          });
        }
        if (createdPermissionIds.length > 0) {
          await prisma.role_permission_info.deleteMany({
            where: { permission_id: { in: createdPermissionIds } },
          });
          await prisma.permission_info.deleteMany({
            where: { id: { in: createdPermissionIds } },
          });
        }
        if (createdUserIds.length > 0) {
          await prisma.user_role_info.deleteMany({
            where: { user_id: { in: createdUserIds } },
          });
          await prisma.user_info.deleteMany({
            where: { id: { in: createdUserIds } },
          });
        }
      }
    } finally {
      await moduleRef?.close();
    }
  });

  async function createIsolatedOperator(tag: string): Promise<number> {
    const user = await prisma.user_info.create({
      data: {
        account: `rbac_conc_op_${tag}_${Date.now()}_${Math.floor(Math.random() * 100_000)}`,
        password: 'not-used-password-hash',
        nick_name: 'RBAC并发测试员',
        avatar: '',
        telephone: '',
        email: '',
        create_at: new Date(),
        is_del: false,
      },
      select: { id: true },
    });
    createdUserIds.push(user.id);
    return user.id;
  }

  it('10 并发创建同名角色（含大小写变体）仅 1 个成功，其余返回 409', async () => {
    const operatorId = await createIsolatedOperator('role_dup');
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 100_000)}`;
    const variants = Array.from({ length: 10 }, (_, idx) =>
      idx % 2 === 0 ? `RbacConcRole_${suffix}` : `rbacconcrole_${suffix}`,
    );

    const results = await Promise.allSettled(
      variants.map((role_name) =>
        roleService.create({ role_name }, operatorId),
      ),
    );

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    for (const item of fulfilled) {
      createdRoleIds.push(item.value.id);
    }

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(9);
    for (const err of rejected) {
      expect(err.reason).toBeInstanceOf(ConflictException);
    }
  });

  it('10 并发创建同 permission_key（含大小写变体）仅 1 个成功，其余返回 409', async () => {
    const operatorId = await createIsolatedOperator('perm_dup');
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 100_000)}`;
    const variants = Array.from({ length: 10 }, (_, idx) =>
      idx % 2 === 0 ? `rbac:ConcKey_${suffix}` : `RBAC:conckey_${suffix}`,
    );

    const results = await Promise.allSettled(
      variants.map((permission_key, idx) =>
        permissionService.create(
          {
            permission_name: `并发权限_${idx}`,
            permission_type: 2,
            permission_key,
          },
          operatorId,
        ),
      ),
    );

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    for (const item of fulfilled) {
      createdPermissionIds.push(item.value.id);
    }

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(9);
    for (const err of rejected) {
      expect(err.reason).toBeInstanceOf(ConflictException);
    }
  });

  it('并发互设父权限（A->B 与 B->A）无死锁且最终不存在环', async () => {
    const operatorId = await createIsolatedOperator('cycle');
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 100_000)}`;
    const permA = await permissionService.create(
      {
        permission_name: '节点A',
        permission_type: 0,
        permission_key: `rbac:cycle_a_${suffix}`,
      },
      operatorId,
    );
    const permB = await permissionService.create(
      {
        permission_name: '节点B',
        permission_type: 0,
        permission_key: `rbac:cycle_b_${suffix}`,
      },
      operatorId,
    );
    createdPermissionIds.push(permA.id, permB.id);

    const results = await Promise.allSettled([
      permissionService.update(permA.id, { parent_id: permB.id }, operatorId),
      permissionService.update(permB.id, { parent_id: permA.id }, operatorId),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(BadRequestException);

    const rows = await prisma.permission_info.findMany({
      where: { id: { in: [permA.id, permB.id] } },
      select: { id: true, parent_id: true },
    });
    const map = new Map(rows.map((r) => [r.id, r.parent_id]));
    expect(
      map.get(permA.id) === permB.id && map.get(permB.id) === permA.id,
    ).toBe(false);
  });

  it('并发在父权限下新增子权限与删除该父权限严格互斥，无孤儿有效子节点', async () => {
    const operatorId = await createIsolatedOperator('parent_del');
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 100_000)}`;
    const parent = await permissionService.create(
      {
        permission_name: '待删父节点',
        permission_type: 0,
        permission_key: `rbac:parent_${suffix}`,
      },
      operatorId,
    );
    createdPermissionIds.push(parent.id);

    const [createRes, deleteRes] = await Promise.allSettled([
      permissionService.create(
        {
          permission_name: '并发子节点',
          permission_type: 1,
          permission_key: `rbac:child_${suffix}`,
          parent_id: parent.id,
        },
        operatorId,
      ),
      permissionService.remove(parent.id, operatorId),
    ]);

    if (createRes.status === 'fulfilled') {
      createdPermissionIds.push(createRes.value.id);
    }

    // 两种合法互斥结果之一：
    // 1) 创建成功、删除因有子权限被 409 拒绝
    // 2) 删除成功、创建因父权限不存在被 400 拒绝
    if (createRes.status === 'fulfilled') {
      expect(deleteRes.status).toBe('rejected');
      if (deleteRes.status === 'rejected') {
        expect(deleteRes.reason).toBeInstanceOf(ConflictException);
      }
    } else {
      expect(createRes.reason).toBeInstanceOf(BadRequestException);
      expect(deleteRes.status).toBe('fulfilled');
    }

    const parentRow = await prisma.permission_info.findUnique({
      where: { id: parent.id },
      select: { is_del: true },
    });
    const activeChildCount = await prisma.permission_info.count({
      where: { parent_id: parent.id, is_del: false },
    });
    if (parentRow?.is_del) {
      expect(activeChildCount).toBe(0);
    }
  });

  it('并发替换角色权限与删除目标权限严格互斥，无重复绑定且最终状态一致', async () => {
    const operatorId = await createIsolatedOperator('rp_race');
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 100_000)}`;
    const role = await roleService.create(
      { role_name: `rbac_conc_rp_role_${suffix}` },
      operatorId,
    );
    const perm1 = await permissionService.create(
      {
        permission_name: '保留权限',
        permission_type: 2,
        permission_key: `rbac:keep_${suffix}`,
      },
      operatorId,
    );
    const perm2 = await permissionService.create(
      {
        permission_name: '待删权限',
        permission_type: 2,
        permission_key: `rbac:drop_${suffix}`,
      },
      operatorId,
    );
    createdRoleIds.push(role.id);
    createdPermissionIds.push(perm1.id, perm2.id);

    const results = await Promise.allSettled([
      roleService.replaceRolePermissions(
        role.id,
        { permission_ids: [perm1.id, perm2.id] },
        operatorId,
      ),
      roleService.replaceRolePermissions(
        role.id,
        { permission_ids: [perm1.id, perm2.id] },
        operatorId,
      ),
      permissionService.remove(perm2.id, operatorId),
    ]);

    for (const res of results) {
      if (res.status === 'rejected') {
        expect(
          res.reason instanceof BadRequestException ||
            res.reason instanceof NotFoundException,
        ).toBe(true);
      }
    }

    const activeLinks = await prisma.role_permission_info.findMany({
      where: { role_id: role.id, is_del: false },
      select: { permission_id: true },
    });
    const uniqueIds = new Set(activeLinks.map((l) => l.permission_id));
    expect(uniqueIds.size).toBe(activeLinks.length);

    // perm2 最终已软删除，不应残留指向 perm2 的有效绑定
    expect(uniqueIds.has(perm2.id)).toBe(false);
  });

  it('跨账号 + 跨角色 + 跨权限 12 路不同键混合并发共享 4 槽位，在默认连接池下零死锁零超时', async () => {
    const operatorId = await createIsolatedOperator('mixed_pool');
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 100_000)}`;

    const accountTasks = Array.from({ length: 4 }, (_, idx) =>
      authService
        .register({
          account: `rbac_mix_u_${idx}_${suffix}`,
          password: 'MixPassword123!',
          nick_name: `混合用户${idx}`,
        })
        .then((res) => {
          createdUserIds.push(res.user.id);
          return res.user.id;
        }),
    );

    const roleTasks = Array.from({ length: 4 }, (_, idx) =>
      roleService
        .create({ role_name: `rbac_mix_r_${idx}_${suffix}` }, operatorId)
        .then((res) => {
          createdRoleIds.push(res.id);
          return res.id;
        }),
    );

    const permTasks = Array.from({ length: 4 }, (_, idx) =>
      permissionService
        .create(
          {
            permission_name: `混合权限${idx}`,
            permission_type: 2,
            permission_key: `rbac:mix_p_${idx}_${suffix}`,
          },
          operatorId,
        )
        .then((res) => {
          createdPermissionIds.push(res.id);
          return res.id;
        }),
    );

    const results = await Promise.all([
      ...accountTasks,
      ...roleTasks,
      ...permTasks,
    ]);
    expect(results).toHaveLength(12);
  });

  it('组合变音符 permission_key 更新严格按 MySQL 排序规则判重返回 409', async () => {
    const operatorId = await createIsolatedOperator('diacritic_key');
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 100_000)}`;

    const baseKey = `order:read_${suffix}`;
    const combiningKey = `o\u0301rder:read_${suffix}`;

    const permA = await permissionService.create(
      {
        permission_name: '基准权限',
        permission_type: 2,
        permission_key: baseKey,
      },
      operatorId,
    );
    const permB = await permissionService.create(
      {
        permission_name: '组合变音符权限',
        permission_type: 2,
        permission_key: combiningKey,
      },
      operatorId,
    );
    createdPermissionIds.push(permA.id, permB.id);

    await expect(
      permissionService.update(
        permA.id,
        { permission_key: combiningKey },
        operatorId,
      ),
    ).rejects.toThrow(ConflictException);
  });
});
