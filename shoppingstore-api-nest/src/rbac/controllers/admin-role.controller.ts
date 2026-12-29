import {
  Body,
  Controller,
  Delete,
  Get,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import type { AuthenticatedUser } from '../../auth/types/auth-user.interface.js';
import { PositiveIntParam } from '../../common/decorators/positive-int-param.decorator.js';
import { ApiErrorResponseDto } from '../../common/dto/api-error-response.dto.js';
import { AssignRolePermissionsDto } from '../dto/assign-role-permissions.dto.js';
import { CreateRoleDto } from '../dto/create-role.dto.js';
import { QueryAdminRoleDto } from '../dto/query-admin-role.dto.js';
import {
  AdminRolePageResponseDto,
  DeleteRoleResponseDto,
  RoleItemDto,
  RolePermissionsResponseDto,
  RoleSummaryDto,
} from '../dto/role-response.dto.js';
import { UpdateRoleDto } from '../dto/update-role.dto.js';
import { RoleService } from '../services/role.service.js';

@ApiTags('admin-roles')
@ApiBearerAuth()
@Controller('admin/roles')
export class AdminRoleController {
  constructor(private readonly roleService: RoleService) {}

  @Get()
  @Permissions('roleInfo:getListByPage')
  @ApiOperation({ summary: '管理端分页查询角色列表' })
  @ApiOkResponse({ type: AdminRolePageResponseDto })
  @ApiBadRequestResponse({
    description: '查询参数非法',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: '缺少 roleInfo:getListByPage 权限',
    type: ApiErrorResponseDto,
  })
  findPage(
    @Query() query: QueryAdminRoleDto,
  ): Promise<AdminRolePageResponseDto> {
    return this.roleService.findPage(query);
  }

  @Get('all')
  @ApiOperation({
    summary: '管理端获取全部有效角色列表（供角色管理与用户分配角色复用）',
  })
  @ApiOkResponse({ type: [RoleSummaryDto] })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: '需具备 roleInfo:getListByPage 或 userRoleInfo:saveRoleData 权限',
    type: ApiErrorResponseDto,
  })
  findAll(@CurrentUser() user: AuthenticatedUser): Promise<RoleSummaryDto[]> {
    return this.roleService.findAllForSelector(user.userId);
  }

  @Get(':id')
  @Permissions('roleInfo:getListByPage')
  @ApiParam({ name: 'id', type: 'integer', description: '角色正整数 ID' })
  @ApiOperation({ summary: '管理端查询单个角色详情' })
  @ApiOkResponse({ type: RoleItemDto })
  @ApiBadRequestResponse({
    description: '角色 ID 格式非法',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '角色不存在',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: '缺少 roleInfo:getListByPage 权限',
    type: ApiErrorResponseDto,
  })
  findById(@PositiveIntParam('id') id: number): Promise<RoleItemDto> {
    return this.roleService.findById(id);
  }

  @Post()
  @Permissions('roleInfo:add')
  @ApiOperation({ summary: '管理端新增角色' })
  @ApiCreatedResponse({ type: RoleItemDto })
  @ApiBadRequestResponse({
    description: '参数校验失败',
    type: ApiErrorResponseDto,
  })
  @ApiConflictResponse({
    description: '角色名称已存在',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: '缺少 roleInfo:add 权限',
    type: ApiErrorResponseDto,
  })
  create(
    @Body() dto: CreateRoleDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<RoleItemDto> {
    return this.roleService.create(dto, user.userId);
  }

  @Patch(':id')
  @Permissions('roleInfo:update')
  @ApiParam({ name: 'id', type: 'integer', description: '角色正整数 ID' })
  @ApiOperation({ summary: '管理端更新角色名称' })
  @ApiOkResponse({ type: RoleItemDto })
  @ApiBadRequestResponse({
    description: '参数校验失败、空请求体或角色 ID 格式非法',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '角色不存在',
    type: ApiErrorResponseDto,
  })
  @ApiConflictResponse({
    description: '角色名称已存在',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: '缺少 roleInfo:update 权限',
    type: ApiErrorResponseDto,
  })
  update(
    @PositiveIntParam('id') id: number,
    @Body() dto: UpdateRoleDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<RoleItemDto> {
    return this.roleService.update(id, dto, user.userId);
  }

  @Delete(':id')
  @Permissions('roleInfo:deleteById')
  @ApiParam({ name: 'id', type: 'integer', description: '角色正整数 ID' })
  @ApiOperation({
    summary:
      '管理端软删除角色（级联软删用户-角色与角色-权限关联，保护默认买家角色与操作者防自锁）',
  })
  @ApiOkResponse({ type: DeleteRoleResponseDto })
  @ApiBadRequestResponse({
    description: '角色 ID 格式非法',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '角色不存在',
    type: ApiErrorResponseDto,
  })
  @ApiConflictResponse({
    description: '默认买家角色不可删除，或删除会导致当前登录账号失去管理权限',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: '缺少 roleInfo:deleteById 权限',
    type: ApiErrorResponseDto,
  })
  remove(
    @PositiveIntParam('id') id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<DeleteRoleResponseDto> {
    return this.roleService.remove(id, user.userId);
  }

  @Get(':id/permissions')
  @Permissions('rolePermissionInfo:savePermission')
  @ApiParam({ name: 'id', type: 'integer', description: '角色正整数 ID' })
  @ApiOperation({ summary: '管理端查询指定角色已绑定的有效权限列表' })
  @ApiOkResponse({ type: RolePermissionsResponseDto })
  @ApiBadRequestResponse({
    description: '角色 ID 格式非法',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '角色不存在',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: '缺少 rolePermissionInfo:savePermission 权限',
    type: ApiErrorResponseDto,
  })
  findPermissions(
    @PositiveIntParam('id') id: number,
  ): Promise<RolePermissionsResponseDto> {
    return this.roleService.findRolePermissions(id);
  }

  @Put(':id/permissions')
  @Permissions('rolePermissionInfo:savePermission')
  @ApiParam({ name: 'id', type: 'integer', description: '角色正整数 ID' })
  @ApiOperation({
    summary: '管理端替换指定角色的权限集合（事务校验存在性、防自锁并差量更新）',
  })
  @ApiOkResponse({ type: RolePermissionsResponseDto })
  @ApiBadRequestResponse({
    description: '角色 ID 格式非法、参数校验失败或包含无效权限 ID',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '角色不存在',
    type: ApiErrorResponseDto,
  })
  @ApiConflictResponse({
    description: '不能移除当前登录账号依赖的权限分配权限',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: '缺少 rolePermissionInfo:savePermission 权限',
    type: ApiErrorResponseDto,
  })
  replacePermissions(
    @PositiveIntParam('id') id: number,
    @Body() dto: AssignRolePermissionsDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<RolePermissionsResponseDto> {
    return this.roleService.replaceRolePermissions(id, dto, user.userId);
  }
}
