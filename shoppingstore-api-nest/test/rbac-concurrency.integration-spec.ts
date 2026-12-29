import 'dotenv/config';
import net from 'node:net';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { AuthModule } from '../src/auth/auth.module.js';
import { AuthService } from '../src/auth/auth.service.js';
import { AdvisoryLockService } from '../src/prisma/advisory-lock.service.js';
import { parseLocalDatabaseUrl } from '../src/prisma/database-url.js';
import { PrismaModule } from '../src/prisma/prisma.module.js';
import {
  type AdvisoryLockPool,
  buildAdvisoryLockPoolConfig,
  createMysql2AdvisoryLockPool,
  poolConfigFromUrl,
  PrismaService,
} from '../src/prisma/prisma.service.js';
import { RbacModule } from '../src/rbac/rbac.module.js';
import { PermissionService } from '../src/rbac/services/permission.service.js';
import { RoleService } from '../src/rbac/services/role.service.js';
import { UserService } from '../src/user/services/user.service.js';
import { UserModule } from '../src/user/user.module.js';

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
  let advisoryLockService: AdvisoryLockService;
  let authService: AuthService;
  let roleService: RoleService;
  let permissionService: PermissionService;
  let userService: UserService;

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
              MAIL_DRIVER: 'noop',
            }),
          ],
        }),
        PrismaModule,
        AuthModule,
        UserModule,
        RbacModule,
      ],
    }).compile();

    prisma = moduleRef.get(PrismaService);
    advisoryLockService = moduleRef.get(AdvisoryLockService);
    authService = moduleRef.get(AuthService);
    roleService = moduleRef.get(RoleService);
    permissionService = moduleRef.get(PermissionService);
    userService = moduleRef.get(UserService);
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

  it('并发替换角色权限与删除目标权限严格互斥（多独立操作者真并发），无重复绑定且最终状态一致', async () => {
    const setupOperatorId = await createIsolatedOperator('rp_race_setup');
    const opReplace1 = await createIsolatedOperator('rp_race_rep1');
    const opReplace2 = await createIsolatedOperator('rp_race_rep2');
    const opDelete = await createIsolatedOperator('rp_race_del');
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 100_000)}`;
    const role = await roleService.create(
      { role_name: `rbac_conc_rp_role_${suffix}` },
      setupOperatorId,
    );
    const perm1 = await permissionService.create(
      {
        permission_name: '保留权限',
        permission_type: 2,
        permission_key: `rbac:keep_${suffix}`,
      },
      setupOperatorId,
    );
    const perm2 = await permissionService.create(
      {
        permission_name: '待删权限',
        permission_type: 2,
        permission_key: `rbac:drop_${suffix}`,
      },
      setupOperatorId,
    );
    createdRoleIds.push(role.id);
    createdPermissionIds.push(perm1.id, perm2.id);

    // 使用 3 个独立操作者绕开 user_info(operatorId) 串行化，真正并发竞争 permission_info 行锁
    const [replaceRes1, replaceRes2, deleteRes] = await Promise.allSettled([
      roleService.replaceRolePermissions(
        role.id,
        { permission_ids: [perm1.id, perm2.id] },
        opReplace1,
      ),
      roleService.replaceRolePermissions(
        role.id,
        { permission_ids: [perm1.id, perm2.id] },
        opReplace2,
      ),
      permissionService.remove(perm2.id, opDelete),
    ]);

    expect(deleteRes.status).toBe('fulfilled');
    for (const res of [replaceRes1, replaceRes2]) {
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

  it('双管理员同时清空各自共享的角色 A 与角色 B 权限时，严格 1 成功 1 返回 409，至少保留 1 个可授权角色', async () => {
    const adminA = await createIsolatedOperator('dual_clear_a');
    const adminB = await createIsolatedOperator('dual_clear_b');
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 100_000)}`;

    const roleA = await roleService.create(
      { role_name: `dual_clear_rA_${suffix}` },
      adminA,
    );
    const roleB = await roleService.create(
      { role_name: `dual_clear_rB_${suffix}` },
      adminA,
    );
    createdRoleIds.push(roleA.id, roleB.id);

    // 确保隔离测试库存在 rolePermissionInfo:savePermission 权限行
    let savePerm = await prisma.permission_info.findFirst({
      where: {
        permission_key: 'rolePermissionInfo:savePermission',
        is_del: false,
      },
      select: { id: true },
    });
    if (!savePerm) {
      savePerm = await prisma.permission_info.create({
        data: {
          permission_name: '分配角色权限',
          permission_type: 2,
          permission_key: 'rolePermissionInfo:savePermission',
          parent_id: 0,
          sort: 0,
          create_at: new Date(),
          is_del: false,
        },
        select: { id: true },
      });
      createdPermissionIds.push(savePerm.id);
    }

    const now = new Date();
    await prisma.role_permission_info.createMany({
      data: [
        {
          role_id: roleA.id,
          permission_id: savePerm.id,
          create_at: now,
          is_del: false,
        },
        {
          role_id: roleB.id,
          permission_id: savePerm.id,
          create_at: now,
          is_del: false,
        },
      ],
    });
    await prisma.user_role_info.createMany({
      data: [
        { user_id: adminA, role_id: roleA.id, create_at: now, is_del: false },
        { user_id: adminA, role_id: roleB.id, create_at: now, is_del: false },
        { user_id: adminB, role_id: roleA.id, create_at: now, is_del: false },
        { user_id: adminB, role_id: roleB.id, create_at: now, is_del: false },
      ],
    });

    const results = await Promise.allSettled([
      roleService.replaceRolePermissions(
        roleA.id,
        { permission_ids: [] },
        adminA,
      ),
      roleService.replaceRolePermissions(
        roleB.id,
        { permission_ids: [] },
        adminB,
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(ConflictException);

    const remainingAuthRoles = await prisma.role_permission_info.count({
      where: {
        role_id: { in: [roleA.id, roleB.id] },
        permission_id: savePerm.id,
        is_del: false,
      },
    });
    expect(remainingAuthRoles).toBe(1);
  });

  it('双管理员同时删除各自共享的角色 A 与角色 B 时，严格 1 成功 1 返回 409，至少保留 1 个有效管理角色', async () => {
    const adminA = await createIsolatedOperator('dual_del_a');
    const adminB = await createIsolatedOperator('dual_del_b');
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 100_000)}`;

    const roleA = await roleService.create(
      { role_name: `dual_del_rA_${suffix}` },
      adminA,
    );
    const roleB = await roleService.create(
      { role_name: `dual_del_rB_${suffix}` },
      adminA,
    );
    createdRoleIds.push(roleA.id, roleB.id);

    let delPerm = await prisma.permission_info.findFirst({
      where: { permission_key: 'roleInfo:deleteById', is_del: false },
      select: { id: true },
    });
    if (!delPerm) {
      delPerm = await prisma.permission_info.create({
        data: {
          permission_name: '删除角色',
          permission_type: 2,
          permission_key: 'roleInfo:deleteById',
          parent_id: 0,
          sort: 0,
          create_at: new Date(),
          is_del: false,
        },
        select: { id: true },
      });
      createdPermissionIds.push(delPerm.id);
    }

    const now = new Date();
    await prisma.role_permission_info.createMany({
      data: [
        {
          role_id: roleA.id,
          permission_id: delPerm.id,
          create_at: now,
          is_del: false,
        },
        {
          role_id: roleB.id,
          permission_id: delPerm.id,
          create_at: now,
          is_del: false,
        },
      ],
    });
    await prisma.user_role_info.createMany({
      data: [
        { user_id: adminA, role_id: roleA.id, create_at: now, is_del: false },
        { user_id: adminA, role_id: roleB.id, create_at: now, is_del: false },
        { user_id: adminB, role_id: roleA.id, create_at: now, is_del: false },
        { user_id: adminB, role_id: roleB.id, create_at: now, is_del: false },
      ],
    });

    const results = await Promise.allSettled([
      roleService.remove(roleA.id, adminA),
      roleService.remove(roleB.id, adminB),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(ConflictException);

    const remainingRoles = await prisma.role_info.count({
      where: { id: { in: [roleA.id, roleB.id] }, is_del: false },
    });
    expect(remainingRoles).toBe(1);
  });

  it('真实 MySQL + TCP 代理故障注入：RELEASE_LOCK 响应黑洞超时或返回 1094 时直接销毁 TCP，零辅助 KILL 连接、零未捕获拒绝、锁立即释放', async () => {
    const testDbUrl = resolveIsolatedTestDatabaseUrl();
    const realDbConfig = poolConfigFromUrl(testDbUrl, false);
    const unhandledErrors: unknown[] = [];
    const onUnhandledRejection = (reason: unknown) => {
      unhandledErrors.push(reason);
    };
    process.on('unhandledRejection', onUnhandledRejection);

    // 启动透明 TCP 代理连接真实 MySQL，用于对“已发出的 RELEASE_LOCK / 挂起查询 / COM_QUIT”注入黑洞与真实 MySQL 1094 ERR 包
    let faultMode:
      | 'blackhole'
      | 'err1094'
      | 'hang_query'
      | 'peer_fin_query'
      | 'blackhole_quit' = 'blackhole';
    let totalAcceptedConnections = 0;
    const activeProxySockets = new Set<net.Socket>();
    const activeUpstreamSockets = new Set<net.Socket>();

    const buildMysqlErrPacket = (
      errorCode: number,
      sqlState: string,
      message: string,
      sequenceId = 1,
    ): Buffer => {
      const msgBuf = Buffer.from(message, 'utf8');
      const payload = Buffer.alloc(1 + 2 + 1 + 5 + msgBuf.length);
      payload[0] = 0xff;
      payload.writeUInt16LE(errorCode, 1);
      payload[3] = 0x23; // '#'
      payload.write(sqlState.slice(0, 5), 4, 'ascii');
      msgBuf.copy(payload, 9);
      const header = Buffer.alloc(4);
      header.writeUIntLE(payload.length, 0, 3);
      header[3] = sequenceId;
      return Buffer.concat([header, payload]);
    };

    const proxyServer = net.createServer((clientSocket) => {
      totalAcceptedConnections += 1;
      activeProxySockets.add(clientSocket);
      let dropServerResponses = false;

      const upstreamSocket = net.connect(realDbConfig.port, realDbConfig.host);
      activeUpstreamSockets.add(upstreamSocket);

      clientSocket.on('data', (chunk) => {
        const text = chunk.toString('utf8');
        if (
          (faultMode === 'blackhole' || faultMode === 'err1094') &&
          text.includes('RELEASE_LOCK')
        ) {
          dropServerResponses = true;
          if (faultMode === 'err1094') {
            // 沿真实 MySQL 协议回传 1094 (ER_NO_SUCH_THREAD) 错误包，触发驱动解析与销毁路径
            clientSocket.write(
              buildMysqlErrPacket(1094, 'HY000', 'Unknown thread id: 999999'),
            );
          }
          // 模拟查询已发往 MySQL（或途中丢弃回包），不向客户端转发正常响应
          return;
        }
        if (faultMode === 'hang_query' && text.includes('hang_me')) {
          dropServerResponses = true;
          return;
        }
        if (faultMode === 'peer_fin_query' && text.includes('fin_me')) {
          dropServerResponses = true;
          // 对端直接发送 TCP FIN，验证 EOF 触发 socket.end() 后并发 conn.destroy() 仍使在途 query 立刻 reject
          clientSocket.end();
          return;
        }
        // MySQL COM_QUIT 数据包：长度=1, seq=0, command=0x01
        if (
          faultMode === 'blackhole_quit' &&
          chunk.length === 5 &&
          chunk[0] === 1 &&
          chunk[4] === 0x01
        ) {
          dropServerResponses = true;
          return;
        }
        upstreamSocket.write(chunk);
      });

      upstreamSocket.on('data', (chunk) => {
        if (!dropServerResponses) {
          clientSocket.write(chunk);
        }
      });

      const cleanup = () => {
        activeProxySockets.delete(clientSocket);
        activeUpstreamSockets.delete(upstreamSocket);
        clientSocket.destroy();
        upstreamSocket.destroy();
      };
      clientSocket.on('close', cleanup);
      clientSocket.on('error', cleanup);
      upstreamSocket.on('close', cleanup);
      upstreamSocket.on('error', cleanup);
    });

    await new Promise<void>((resolve) =>
      proxyServer.listen(0, '127.0.0.1', resolve),
    );
    const proxyPort = (proxyServer.address() as net.AddressInfo).port;
    const proxyLockPool = createMysql2AdvisoryLockPool(
      buildAdvisoryLockPoolConfig({
        ...realDbConfig,
        host: '127.0.0.1',
        port: proxyPort,
      }),
    );

    const proxyPrisma = {
      getAdvisoryLockPool: async () => proxyLockPool,
    } as unknown as PrismaService;
    const proxyLockService = new AdvisoryLockService(proxyPrisma);

    const resolveMysqlAdvisoryLockKey = async (
      namespace: string,
      rawKey: string,
    ): Promise<string> => {
      const rows = await prisma.$queryRaw<Array<{ lockKey: string }>>`
        SELECT CONCAT(
          ${namespace},
          LEFT(
            SHA2(
              WEIGHT_STRING(
                CAST(${rawKey} AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_general_ci
              ),
              256
            ),
            32
          )
        ) AS lockKey
      `;
      return rows[0].lockKey;
    };

    const queryIsFreeLock = async (lockKey: string): Promise<number> => {
      const freeRows = await prisma.$queryRaw<Array<{ free: number | bigint }>>`
        SELECT IS_FREE_LOCK(${lockKey}) AS free
      `;
      return Number(freeRows[0]?.free);
    };

    const key = `tcp_blackhole_${Date.now()}_${Math.floor(Math.random() * 100_000)}`;
    const expectedLockKey = await resolveMysqlAdvisoryLockKey(
      'rbac:role:',
      key,
    );
    const key1094 = `err1094_${Date.now()}_${Math.floor(Math.random() * 100_000)}`;
    const expectedLockKey1094 = await resolveMysqlAdvisoryLockKey(
      'rbac:role:',
      key1094,
    );

    const waitForProxySocketsClosed = async () => {
      const closeDeadline = Date.now() + 1_000;
      while (
        Date.now() < closeDeadline &&
        (activeProxySockets.size > 0 || activeUpstreamSockets.size > 0)
      ) {
        await new Promise((r) => setTimeout(r, 15));
      }
      expect(activeProxySockets.size).toBe(0);
      expect(activeUpstreamSockets.size).toBe(0);
    };

    const waitForLockFree = async (lockKey: string) => {
      let isFree = 0;
      const freeDeadline = Date.now() + 1_000;
      while (Date.now() < freeDeadline) {
        isFree = await queryIsFreeLock(lockKey);
        if (isFree === 1) {
          break;
        }
        await new Promise((r) => setTimeout(r, 15));
      }
      expect(isFree).toBe(1);
    };

    try {
      // 场景 1：真实发出 RELEASE_LOCK 后代理黑洞丢弃回包 -> 3s 超时触发 conn.destroy() 直接关闭 TCP
      faultMode = 'blackhole';
      await expect(
        proxyLockService.withLock(
          {
            namespace: 'rbac:role:',
            key,
            duplicateMessage: 'dup',
            busyMessage: 'busy',
          },
          async () => {
            // 持锁期间真实 MySQL 命名锁必须为已占用（IS_FREE_LOCK = 0），防止锁键不匹配造成假阳性
            expect(await queryIsFreeLock(expectedLockKey)).toBe(0);
            return 'ok-after-blackhole';
          },
        ),
      ).resolves.toBe('ok-after-blackhole');

      // 确认所有代理 TCP 连接真正关闭，且总建连数仅为 1（未新建任何辅助 KILL 连接）
      await waitForProxySocketsClosed();
      expect(totalAcceptedConnections).toBe(1);

      // MySQL 服务端应已彻底释放该会话持有的命名锁（IS_FREE_LOCK = 1）
      await waitForLockFree(expectedLockKey);

      // 场景 2：真实发出 RELEASE_LOCK 后代理返回 MySQL 1094（ER_NO_SUCH_THREAD）协议错误包 -> 直接销毁 TCP，零辅助连接、零未捕获拒绝
      faultMode = 'err1094';
      await expect(
        proxyLockService.withLock(
          {
            namespace: 'rbac:role:',
            key: key1094,
            duplicateMessage: 'dup',
            busyMessage: 'busy',
          },
          async () => {
            expect(await queryIsFreeLock(expectedLockKey1094)).toBe(0);
            return 'ok-after-1094';
          },
        ),
      ).resolves.toBe('ok-after-1094');

      await waitForProxySocketsClosed();
      expect(totalAcceptedConnections).toBe(2);
      await waitForLockFree(expectedLockKey1094);

      // 场景 3：在途查询黑洞期间主动调用 conn.destroy() -> query Promise 立即 reject（不永久挂起）且 TCP 立刻关闭
      faultMode = 'hang_query';
      const hungConn = await proxyLockPool.getConnection();
      const startedAt = Date.now();
      const inFlightQuery = hungConn.query("SELECT 'hang_me' AS v");
      await new Promise((r) => setTimeout(r, 30));
      hungConn.destroy();
      await expect(inFlightQuery).rejects.toThrow();
      expect(Date.now() - startedAt).toBeLessThan(1_000);
      await waitForProxySocketsClosed();

      // 场景 3b：在途查询遭遇对端 TCP FIN 与 conn.destroy() 竞态 -> query Promise 仍立即 reject，绝不挂死
      faultMode = 'peer_fin_query';
      const finConn = await proxyLockPool.getConnection();
      const finStart = Date.now();
      const finQuery = finConn.query("SELECT 'fin_me' AS v");
      // 提前挂载 noop catch，避免在 await setTimeout 期间同步 reject 触发 PromiseRejectionHandledWarning
      finQuery.catch(() => undefined);
      await new Promise((r) => setTimeout(r, 10));
      finConn.destroy();
      await expect(finQuery).rejects.toThrow();
      expect(Date.now() - finStart).toBeLessThan(1_000);
      await waitForProxySocketsClosed();

      // 场景 4：空闲连接在 COM_QUIT 黑洞场景下调用 end() -> 宽限期后强拆残余空闲 TCP socket，且后续 getConnection 立即报错
      faultMode = 'blackhole_quit';
      const idleConn = await proxyLockPool.getConnection();
      await idleConn.query('SELECT 1 AS ok');
      await idleConn.release();
      expect(activeProxySockets.size).toBe(1);
      await proxyLockPool.end();
      await waitForProxySocketsClosed();
      await expect(proxyLockPool.getConnection()).rejects.toThrow(
        'Advisory lock pool is closed',
      );

      // 等待一个事件循环确认零 unhandledRejection（进程安全存活）
      await new Promise((r) => setTimeout(r, 50));
      expect(unhandledErrors).toEqual([]);

      // 两个键均可立即重新正常取锁
      await expect(
        advisoryLockService.withLock(
          {
            namespace: 'rbac:role:',
            key,
            duplicateMessage: 'dup',
            busyMessage: 'busy',
          },
          async () => 'reacquired-1',
        ),
      ).resolves.toBe('reacquired-1');
      await expect(
        advisoryLockService.withLock(
          {
            namespace: 'rbac:role:',
            key: key1094,
            duplicateMessage: 'dup',
            busyMessage: 'busy',
          },
          async () => 'reacquired-2',
        ),
      ).resolves.toBe('reacquired-2');
    } finally {
      process.off('unhandledRejection', onUnhandledRejection);
      await proxyLockPool.end().catch(() => undefined);
      for (const sock of activeProxySockets) {
        sock.destroy();
      }
      for (const sock of activeUpstreamSockets) {
        sock.destroy();
      }
      await new Promise<void>((resolve) => proxyServer.close(() => resolve()));
    }
  });

  it('并发删除角色与替换用户角色/管理端建号严格互斥，不会残留指向已软删角色的有效绑定', async () => {
    const operatorId = await createIsolatedOperator('user_role_del_race');
    const targetUserId = await createIsolatedOperator('user_role_target');
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 100_000)}`;

    const targetRole = await roleService.create(
      { role_name: `race_del_role_${suffix}` },
      operatorId,
    );
    createdRoleIds.push(targetRole.id);

    // 给 operator 赋予 userRoleInfo:saveRoleData 权限以支持 createAdminUser 显式指定 role_ids
    const operatorRole = await roleService.create(
      { role_name: `race_op_role_${suffix}` },
      operatorId,
    );
    createdRoleIds.push(operatorRole.id);

    let assignUserRolePerm = await prisma.permission_info.findFirst({
      where: { permission_key: 'userRoleInfo:saveRoleData', is_del: false },
      select: { id: true },
    });
    if (!assignUserRolePerm) {
      assignUserRolePerm = await prisma.permission_info.create({
        data: {
          permission_name: '分配用户角色',
          permission_type: 2,
          permission_key: 'userRoleInfo:saveRoleData',
          parent_id: 0,
          sort: 0,
          create_at: new Date(),
          is_del: false,
        },
        select: { id: true },
      });
      createdPermissionIds.push(assignUserRolePerm.id);
    }

    const now = new Date();
    await prisma.role_permission_info.create({
      data: {
        role_id: operatorRole.id,
        permission_id: assignUserRolePerm.id,
        create_at: now,
        is_del: false,
      },
    });
    await prisma.user_role_info.create({
      data: {
        user_id: operatorId,
        role_id: operatorRole.id,
        create_at: now,
        is_del: false,
      },
    });

    const [replaceRes, createRes, deleteRes] = await Promise.allSettled([
      userService.replaceAdminUserRoles(
        targetUserId,
        { role_ids: [targetRole.id] },
        operatorId,
      ),
      userService.createAdminUser(
        {
          account: `race_new_user_${suffix}`,
          password: 'RacePassword123!',
          role_ids: [targetRole.id],
        },
        operatorId,
      ),
      roleService.remove(targetRole.id, operatorId),
    ]);

    if (createRes.status === 'fulfilled') {
      createdUserIds.push(createRes.value.id);
    }

    expect(deleteRes.status).toBe('fulfilled');
    for (const r of [replaceRes, createRes]) {
      if (r.status === 'rejected') {
        expect(r.reason).toBeInstanceOf(BadRequestException);
      }
    }

    // 无论执行先后顺序，targetRole 最终已软删，绝不允许残留指向 targetRole 的有效 user_role_info
    const danglingCount = await prisma.user_role_info.count({
      where: { role_id: targetRole.id, is_del: false },
    });
    expect(danglingCount).toBe(0);
  });

  it('服务停机排空保护：end() 期间不提前释放活跃命名锁，等待在途事务提交后再放锁，且超时有界', async () => {
    const testDbUrl = resolveIsolatedTestDatabaseUrl();
    const realDbConfig = poolConfigFromUrl(testDbUrl, false);
    const poolA = createMysql2AdvisoryLockPool(
      buildAdvisoryLockPoolConfig(realDbConfig),
    );
    const poolB = createMysql2AdvisoryLockPool(
      buildAdvisoryLockPoolConfig(realDbConfig),
    );
    const lockServiceA = new AdvisoryLockService({
      getAdvisoryLockPool: async () => poolA,
    } as unknown as PrismaService);
    const lockServiceB = new AdvisoryLockService({
      getAdvisoryLockPool: async () => poolB,
    } as unknown as PrismaService);

    const key = `shutdown_drain_${Date.now()}_${Math.floor(Math.random() * 100_000)}`;
    const lockKeyRows = await prisma.$queryRaw<Array<{ lockKey: string }>>`
      SELECT CONCAT(
        'rbac:role:',
        LEFT(
          SHA2(
            WEIGHT_STRING(
              CAST(${key} AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_general_ci
            ),
            256
          ),
          32
        )
      ) AS lockKey
    `;
    const actualLockKey = lockKeyRows[0].lockKey;

    let instanceACommittedAt = 0;
    let instanceBAcquiredAt = 0;
    let enteredLockA!: () => void;
    const lockAEntered = new Promise<void>((resolve) => {
      enteredLockA = resolve;
    });
    let poolTimeout: AdvisoryLockPool | undefined;
    let poolQueued: AdvisoryLockPool | undefined;

    try {
      const taskA = lockServiceA.withLock(
        {
          namespace: 'rbac:role:',
          key,
          duplicateMessage: 'dup',
          busyMessage: 'busy',
        },
        async () => {
          enteredLockA();
          // 模拟业务事务在主池继续执行 250ms 后提交
          await new Promise((r) => setTimeout(r, 250));
          instanceACommittedAt = Date.now();
          return 'A-committed';
        },
      );

      await lockAEntered;

      // 实例 A 开始停机：立即拒收新连接，但必须等待持锁业务事务完成
      const endAPromise = poolA.end();
      await expect(poolA.getConnection()).rejects.toThrow(
        'Advisory lock pool is closed',
      );

      // 停机发出 40ms 后，实例 A 仍未提交，此时 MySQL 命名锁必须仍由 A 持有
      await new Promise((r) => setTimeout(r, 40));
      const freeWhileDraining = await prisma.$queryRaw<
        Array<{ free: number | bigint }>
      >`
        SELECT IS_FREE_LOCK(${actualLockKey}) AS free
      `;
      expect(Number(freeWhileDraining[0]?.free)).toBe(0);

      // 实例 B 并发争抢同一把锁：必须等到 A 提交并释放后才能拿到锁，绝不重叠
      const taskB = lockServiceB.withLock(
        {
          namespace: 'rbac:role:',
          key,
          duplicateMessage: 'dup',
          busyMessage: 'busy',
        },
        async () => {
          instanceBAcquiredAt = Date.now();
          return 'B-acquired';
        },
      );

      const [resA, resB] = await Promise.all([taskA, taskB, endAPromise]);
      expect(resA).toBe('A-committed');
      expect(resB).toBe('B-acquired');
      expect(instanceACommittedAt).toBeGreaterThan(0);
      expect(instanceBAcquiredAt).toBeGreaterThanOrEqual(instanceACommittedAt);

      // 有界排空超时验证：持锁连接永不归还时，end() 在 drainTimeoutMs 后强拆并报错退出
      poolTimeout = createMysql2AdvisoryLockPool(
        buildAdvisoryLockPoolConfig(realDbConfig),
        { drainTimeoutMs: 200, socketCloseGraceMs: 50 },
      );
      const stuckKey = `stuck_drain_${Date.now()}_${Math.floor(Math.random() * 100_000)}`;
      const stuckConn = await poolTimeout.getConnection();
      await stuckConn.query('SELECT GET_LOCK(?, 3) AS locked', [stuckKey]);

      const drainStart = Date.now();
      await expect(poolTimeout.end()).rejects.toThrow(
        /Advisory lock pool drain timed out after 200ms/,
      );
      expect(Date.now() - drainStart).toBeLessThan(1_500);

      const freeDeadline = Date.now() + 1_000;
      let stuckFree = 0;
      while (Date.now() < freeDeadline) {
        const rows = await prisma.$queryRaw<Array<{ free: number | bigint }>>`
          SELECT IS_FREE_LOCK(${stuckKey}) AS free
        `;
        stuckFree = Number(rows[0]?.free);
        if (stuckFree === 1) {
          break;
        }
        await new Promise((r) => setTimeout(r, 15));
      }
      expect(stuckFree).toBe(1);

      // 排队等待者场景（含双活跃持有者错峰归还）：
      // connectionLimit=2，2 个活跃持有者 + 2 个 _connectionQueue 排队等待者；
      // holder1 先归还触发 nextTick 创建 closedSocket1 并由 microtask 同步置 socket.closed=true，
      // 紧接着 holder2 归还唤醒 end()：必须以真实 close 事件为准清理完所有占位连接，end() 正常 resolve 绝不抛 PROTOCOL_CONNECTION_LOST
      poolQueued = createMysql2AdvisoryLockPool({
        ...buildAdvisoryLockPoolConfig(realDbConfig),
        connectionLimit: 2,
        maxIdle: 0,
      });
      const [holder1, holder2] = await Promise.all([
        poolQueued.getConnection(),
        poolQueued.getConnection(),
      ]);
      const queued1 = poolQueued.getConnection();
      const queued2 = poolQueued.getConnection();
      queued1.catch(() => undefined);
      queued2.catch(() => undefined);

      const queuedEndPromise = poolQueued.end();
      await new Promise((r) => setTimeout(r, 20));
      await holder1.release();
      // 让 mysql2 的 process.nextTick 唤醒 queued1 创建 closedSocket1，并在同一 turn 的 microtask 触发 destroy 后再释放 holder2
      await new Promise<void>((resolve) => {
        process.nextTick(() => {
          queueMicrotask(() => {
            queueMicrotask(() => {
              void holder2.release();
              resolve();
            });
          });
        });
      });

      await expect(queuedEndPromise).resolves.toBeUndefined();
      await expect(queued1).rejects.toThrow();
      await expect(queued2).rejects.toThrow();
    } finally {
      await poolA.end().catch(() => undefined);
      await poolB.end().catch(() => undefined);
      await poolTimeout?.end().catch(() => undefined);
      await poolQueued?.end().catch(() => undefined);
    }
  });

  it('空闲连接自动回收在对端忽略半关闭 FIN 时零残留泄漏，且握手期间停机不遗漏存活连接', async () => {
    const testDbUrl = resolveIsolatedTestDatabaseUrl();
    const realDbConfig = poolConfigFromUrl(testDbUrl, false);
    const unhandledErrors: unknown[] = [];
    const onUnhandledRejection = (reason: unknown) => {
      unhandledErrors.push(reason);
    };
    process.on('unhandledRejection', onUnhandledRejection);

    // 场景 1：allowHalfOpen=true 模拟对端收到客户端 FIN 后不回 FIN 的静默断连，验证 3 轮空闲自动回收零残留
    const idleProxySockets = new Set<net.Socket>();
    const idleUpstreamSockets = new Set<net.Socket>();
    const idleProxyServer = net.createServer(
      { allowHalfOpen: true },
      (clientSocket) => {
        idleProxySockets.add(clientSocket);
        const upstreamSocket = net.connect(
          realDbConfig.port,
          realDbConfig.host,
        );
        idleUpstreamSockets.add(upstreamSocket);

        clientSocket.on('data', (chunk) => {
          if (!upstreamSocket.destroyed) {
            upstreamSocket.write(chunk);
          }
        });
        // 故意忽略 clientSocket 'end' 事件（不向客户端回发 FIN），复现半关闭连接泄漏场景
        clientSocket.on('end', () => undefined);
        upstreamSocket.on('data', (chunk) => {
          if (!clientSocket.destroyed) {
            clientSocket.write(chunk);
          }
        });

        const cleanup = () => {
          idleProxySockets.delete(clientSocket);
          idleUpstreamSockets.delete(upstreamSocket);
          clientSocket.destroy();
          upstreamSocket.destroy();
        };
        clientSocket.on('close', cleanup);
        clientSocket.on('error', cleanup);
        upstreamSocket.on('close', cleanup);
        upstreamSocket.on('error', cleanup);
      },
    );

    // 场景 2：接受 TCP 后挂起 MySQL 握手 greeting，验证握手期并发 end() 不遗漏连接
    const handshakeProxySockets = new Set<net.Socket>();
    const handshakeServer = net.createServer((clientSocket) => {
      handshakeProxySockets.add(clientSocket);
      const cleanup = () => {
        handshakeProxySockets.delete(clientSocket);
        clientSocket.destroy();
      };
      clientSocket.on('close', cleanup);
      clientSocket.on('error', cleanup);
    });

    await Promise.all([
      new Promise<void>((resolve) =>
        idleProxyServer.listen(0, '127.0.0.1', resolve),
      ),
      new Promise<void>((resolve) =>
        handshakeServer.listen(0, '127.0.0.1', resolve),
      ),
    ]);

    const idleProxyPort = (idleProxyServer.address() as net.AddressInfo).port;
    const handshakePort = (handshakeServer.address() as net.AddressInfo).port;

    const idlePool = createMysql2AdvisoryLockPool(
      {
        ...buildAdvisoryLockPoolConfig({
          ...realDbConfig,
          host: '127.0.0.1',
          port: idleProxyPort,
        }),
        maxIdle: 0,
        idleTimeout: 50,
      },
      { socketCloseGraceMs: 80 },
    );

    const handshakePool = createMysql2AdvisoryLockPool(
      buildAdvisoryLockPoolConfig({
        ...realDbConfig,
        host: '127.0.0.1',
        port: handshakePort,
      }),
      { socketCloseGraceMs: 80 },
    );

    try {
      // 连续 3 轮各自打开 2 条连接并归还，验证每轮空闲自动回收后代理侧残留连接均回落至 0
      for (let round = 0; round < 3; round += 1) {
        const [c1, c2] = await Promise.all([
          idlePool.getConnection(),
          idlePool.getConnection(),
        ]);
        await Promise.all([c1.query('SELECT 1'), c2.query('SELECT 1')]);
        expect(idleProxySockets.size).toBe(2);
        await c1.release();
        await c2.release();

        const reapDeadline = Date.now() + 2_500;
        while (
          Date.now() < reapDeadline &&
          (idleProxySockets.size > 0 || idleUpstreamSockets.size > 0)
        ) {
          await new Promise((r) => setTimeout(r, 25));
        }
        expect(idleProxySockets.size).toBe(0);
        expect(idleUpstreamSockets.size).toBe(0);
      }

      await idlePool.end();

      // 握手期间并发调用 end()：连接尚未触发 pool 'connection' 事件，停机后仍须全部关闭
      const pendingHandshake = handshakePool.getConnection();
      pendingHandshake.catch(() => undefined);

      const connectDeadline = Date.now() + 1_000;
      while (Date.now() < connectDeadline && handshakeProxySockets.size === 0) {
        await new Promise((r) => setTimeout(r, 10));
      }
      expect(handshakeProxySockets.size).toBe(1);

      await handshakePool.end();
      await expect(pendingHandshake).rejects.toThrow();

      // 等待 300ms 确认无任何握手连接残留存活
      await new Promise((r) => setTimeout(r, 300));
      expect(handshakeProxySockets.size).toBe(0);
      expect(unhandledErrors).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandledRejection);
      await idlePool.end().catch(() => undefined);
      await handshakePool.end().catch(() => undefined);
      for (const sock of idleProxySockets) {
        sock.destroy();
      }
      for (const sock of idleUpstreamSockets) {
        sock.destroy();
      }
      for (const sock of handshakeProxySockets) {
        sock.destroy();
      }
      await Promise.all([
        new Promise<void>((resolve) => idleProxyServer.close(() => resolve())),
        new Promise<void>((resolve) => handshakeServer.close(() => resolve())),
      ]);
    }
  });
});
