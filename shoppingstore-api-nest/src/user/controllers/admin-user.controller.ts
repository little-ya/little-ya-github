import {
  Body,
  Controller,
  Delete,
  Get,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiPayloadTooLargeResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import type { AuthenticatedUser } from '../../auth/types/auth-user.interface.js';
import { PositiveIntParam } from '../../common/decorators/positive-int-param.decorator.js';
import { ApiErrorResponseDto } from '../../common/dto/api-error-response.dto.js';
import { AssignUserRolesDto } from '../dto/assign-user-roles.dto.js';
import { CreateAdminUserDto } from '../dto/create-admin-user.dto.js';
import { QueryAdminUserDto } from '../dto/query-admin-user.dto.js';
import { UpdateAdminUserDto } from '../dto/update-admin-user.dto.js';
import {
  AdminUserItemDto,
  AdminUserPageResponseDto,
  AvatarUploadResponseDto,
  DeleteUserResponseDto,
  UserRoleSummaryDto,
} from '../dto/user-response.dto.js';
import { UserService } from '../services/user.service.js';

@ApiTags('admin-users')
@ApiBearerAuth()
@Controller('admin/users')
export class AdminUserController {
  constructor(private readonly userService: UserService) {}

  @Get()
  @Permissions('userInfo:getListByPage')
  @ApiOperation({ summary: '管理端分页查询用户列表（含有效角色聚合）' })
  @ApiOkResponse({ type: AdminUserPageResponseDto })
  @ApiBadRequestResponse({
    description: '查询参数非法',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: '缺少 userInfo:getListByPage 权限',
    type: ApiErrorResponseDto,
  })
  findPage(
    @Query() query: QueryAdminUserDto,
  ): Promise<AdminUserPageResponseDto> {
    return this.userService.findAdminPage(query);
  }

  @Post('avatar')
  @Permissions('userInfo:update')
  @UseInterceptors(FileInterceptor('avatar'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['avatar'],
      properties: {
        avatar: {
          type: 'string',
          format: 'binary',
          description: '用户头像图片文件（JPEG/PNG/GIF/WebP）',
        },
      },
    },
  })
  @ApiOperation({ summary: '管理端上传用户头像文件并返回访问 URL' })
  @ApiCreatedResponse({ type: AvatarUploadResponseDto })
  @ApiBadRequestResponse({
    description: '缺少文件或图片格式/魔数不合法',
    type: ApiErrorResponseDto,
  })
  @ApiPayloadTooLargeResponse({
    description: '图片超过大小限制',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: '缺少 userInfo:update 权限',
    type: ApiErrorResponseDto,
  })
  uploadAvatar(
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<AvatarUploadResponseDto> {
    return this.userService.uploadAdminAvatar(file);
  }

  @Get(':id')
  @Permissions('userInfo:getListByPage')
  @ApiParam({ name: 'id', type: 'integer', description: '用户正整数 ID' })
  @ApiOperation({ summary: '管理端查询单个用户详情（含有效角色）' })
  @ApiOkResponse({ type: AdminUserItemDto })
  @ApiBadRequestResponse({
    description: '用户 ID 格式非法',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '用户不存在',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: '缺少 userInfo:getListByPage 权限',
    type: ApiErrorResponseDto,
  })
  findById(@PositiveIntParam('id') id: number): Promise<AdminUserItemDto> {
    return this.userService.findAdminById(id);
  }

  @Post()
  @Permissions('userInfo:add')
  @ApiOperation({
    summary: '管理端新增用户（bcrypt 加密，未传 role_ids 时自动绑定默认角色）',
  })
  @ApiCreatedResponse({ type: AdminUserItemDto })
  @ApiBadRequestResponse({
    description: '参数校验失败或包含无效角色 ID',
    type: ApiErrorResponseDto,
  })
  @ApiConflictResponse({
    description: '账号已存在',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description:
      '缺少 userInfo:add 权限（显式指定 role_ids 时还需 userRoleInfo:saveRoleData 权限）',
    type: ApiErrorResponseDto,
  })
  create(
    @Body() dto: CreateAdminUserDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AdminUserItemDto> {
    return this.userService.createAdminUser(dto, user.userId);
  }

  @Patch(':id')
  @Permissions('userInfo:update')
  @ApiParam({ name: 'id', type: 'integer', description: '用户正整数 ID' })
  @ApiOperation({ summary: '管理端更新用户资料（支持部分字段更新）' })
  @ApiOkResponse({ type: AdminUserItemDto })
  @ApiBadRequestResponse({
    description: '参数校验失败、空请求体或用户 ID 格式非法',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '用户不存在',
    type: ApiErrorResponseDto,
  })
  @ApiConflictResponse({
    description: '目标账号已被其他用户占用',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: '缺少 userInfo:update 权限',
    type: ApiErrorResponseDto,
  })
  update(
    @PositiveIntParam('id') id: number,
    @Body() dto: UpdateAdminUserDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AdminUserItemDto> {
    return this.userService.updateAdminUser(id, dto, user.userId);
  }

  @Delete(':id')
  @Permissions('userInfo:deleteById')
  @ApiParam({ name: 'id', type: 'integer', description: '用户正整数 ID' })
  @ApiOperation({
    summary: '管理端软删除用户（禁删当前登录账号，级联软删角色与未用重置令牌）',
  })
  @ApiOkResponse({ type: DeleteUserResponseDto })
  @ApiBadRequestResponse({
    description: '用户 ID 格式非法',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '用户不存在',
    type: ApiErrorResponseDto,
  })
  @ApiConflictResponse({
    description: '不能删除当前登录账号',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: '缺少 userInfo:deleteById 权限',
    type: ApiErrorResponseDto,
  })
  remove(
    @PositiveIntParam('id') id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<DeleteUserResponseDto> {
    return this.userService.removeAdminUser(id, user.userId);
  }

  @Get(':id/roles')
  @Permissions('userRoleInfo:saveRoleData')
  @ApiParam({ name: 'id', type: 'integer', description: '用户正整数 ID' })
  @ApiOperation({ summary: '管理端查询指定用户的有效角色列表' })
  @ApiOkResponse({ type: [UserRoleSummaryDto] })
  @ApiBadRequestResponse({
    description: '用户 ID 格式非法',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '用户不存在',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: '缺少 userRoleInfo:saveRoleData 权限',
    type: ApiErrorResponseDto,
  })
  findRoles(@PositiveIntParam('id') id: number): Promise<UserRoleSummaryDto[]> {
    return this.userService.findAdminUserRoles(id);
  }

  @Put(':id/roles')
  @Permissions('userRoleInfo:saveRoleData')
  @ApiParam({ name: 'id', type: 'integer', description: '用户正整数 ID' })
  @ApiOperation({
    summary: '管理端替换指定用户的角色分配（事务校验角色存在性并差量更新）',
  })
  @ApiOkResponse({ type: [UserRoleSummaryDto] })
  @ApiBadRequestResponse({
    description: '用户 ID 格式非法、参数校验失败或包含无效角色 ID',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '用户不存在',
    type: ApiErrorResponseDto,
  })
  @ApiConflictResponse({
    description: '不能清空当前登录账号的全部角色',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: '缺少 userRoleInfo:saveRoleData 权限',
    type: ApiErrorResponseDto,
  })
  replaceRoles(
    @PositiveIntParam('id') id: number,
    @Body() dto: AssignUserRolesDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<UserRoleSummaryDto[]> {
    return this.userService.replaceAdminUserRoles(id, dto, user.userId);
  }
}
