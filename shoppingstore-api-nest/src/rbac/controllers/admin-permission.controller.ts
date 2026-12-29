import { Body, Controller, Delete, Get, Patch, Post } from '@nestjs/common';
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
import { CreatePermissionDto } from '../dto/create-permission.dto.js';
import {
  AdminPermissionItemDto,
  AdminPermissionTreeNodeDto,
  DeletePermissionResponseDto,
} from '../dto/permission-response.dto.js';
import { UpdatePermissionDto } from '../dto/update-permission.dto.js';
import { PermissionService } from '../services/permission.service.js';

@ApiTags('admin-permissions')
@ApiBearerAuth()
@Controller('admin/permissions')
export class AdminPermissionController {
  constructor(private readonly permissionService: PermissionService) {}

  @Get('tree')
  @ApiOperation({
    summary: '管理端获取完整有效权限树（按 sort、id 升序）',
  })
  @ApiOkResponse({ type: [AdminPermissionTreeNodeDto] })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description:
      '需具备 permissionInfo:getPermissionTreeData 或 rolePermissionInfo:savePermission 权限',
    type: ApiErrorResponseDto,
  })
  getTree(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AdminPermissionTreeNodeDto[]> {
    return this.permissionService.getTree(user.userId);
  }

  @Get(':id')
  @Permissions('permissionInfo:getPermissionTreeData')
  @ApiParam({ name: 'id', type: 'integer', description: '权限正整数 ID' })
  @ApiOperation({ summary: '管理端查询单个权限详情' })
  @ApiOkResponse({ type: AdminPermissionItemDto })
  @ApiBadRequestResponse({
    description: '权限 ID 格式非法',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '权限不存在',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: '缺少 permissionInfo:getPermissionTreeData 权限',
    type: ApiErrorResponseDto,
  })
  findById(@PositiveIntParam('id') id: number): Promise<AdminPermissionItemDto> {
    return this.permissionService.findById(id);
  }

  @Post()
  @Permissions('permissionInfo:add')
  @ApiOperation({ summary: '管理端新增权限节点' })
  @ApiCreatedResponse({ type: AdminPermissionItemDto })
  @ApiBadRequestResponse({
    description: '参数校验失败或父权限不存在',
    type: ApiErrorResponseDto,
  })
  @ApiConflictResponse({
    description: '权限标识已存在',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: '缺少 permissionInfo:add 权限',
    type: ApiErrorResponseDto,
  })
  create(
    @Body() dto: CreatePermissionDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AdminPermissionItemDto> {
    return this.permissionService.create(dto, user.userId);
  }

  @Patch(':id')
  @Permissions('permissionInfo:update')
  @ApiParam({ name: 'id', type: 'integer', description: '权限正整数 ID' })
  @ApiOperation({ summary: '管理端更新权限节点（含父级调整防环与防自锁）' })
  @ApiOkResponse({ type: AdminPermissionItemDto })
  @ApiBadRequestResponse({
    description: '参数非法、空请求体、父权限不存在或构成循环引用',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '权限不存在',
    type: ApiErrorResponseDto,
  })
  @ApiConflictResponse({
    description: '权限标识已存在，或修改会导致当前登录账号失去管理权限',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description:
      '缺少 permissionInfo:update 权限，或修改已绑定角色权限的 permission_key 但缺少 rolePermissionInfo:savePermission 权限',
    type: ApiErrorResponseDto,
  })
  update(
    @PositiveIntParam('id') id: number,
    @Body() dto: UpdatePermissionDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AdminPermissionItemDto> {
    return this.permissionService.update(id, dto, user.userId);
  }

  @Delete(':id')
  @Permissions('permissionInfo:deleteById')
  @ApiParam({ name: 'id', type: 'integer', description: '权限正整数 ID' })
  @ApiOperation({
    summary:
      '管理端软删除权限节点（有子权限拒绝，无子权限级联软删角色-权限关联并防自锁）',
  })
  @ApiOkResponse({ type: DeletePermissionResponseDto })
  @ApiBadRequestResponse({
    description: '权限 ID 格式非法',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '权限不存在',
    type: ApiErrorResponseDto,
  })
  @ApiConflictResponse({
    description: '存在未删除的子权限，或删除会导致当前登录账号失去管理权限',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: '缺少 permissionInfo:deleteById 权限',
    type: ApiErrorResponseDto,
  })
  remove(
    @PositiveIntParam('id') id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<DeletePermissionResponseDto> {
    return this.permissionService.remove(id, user.userId);
  }
}
