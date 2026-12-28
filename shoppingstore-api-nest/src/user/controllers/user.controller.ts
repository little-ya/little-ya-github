import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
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
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { Public } from '../../auth/decorators/public.decorator.js';
import { SafeUserDto } from '../../auth/dto/auth-response.dto.js';
import type { AuthenticatedUser } from '../../auth/types/auth-user.interface.js';
import { ApiErrorResponseDto } from '../../common/dto/api-error-response.dto.js';
import { ChangePasswordDto } from '../dto/change-password.dto.js';
import { ConfirmPasswordResetDto } from '../dto/confirm-password-reset.dto.js';
import { RequestPasswordResetDto } from '../dto/request-password-reset.dto.js';
import { UpdateProfileDto } from '../dto/update-profile.dto.js';
import {
  PasswordResetRequestedResponseDto,
  PasswordUpdatedResponseDto,
} from '../dto/user-response.dto.js';
import { UserService } from '../services/user.service.js';

@ApiTags('users')
@Controller('users')
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Patch('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: '更新当前登录用户个人资料（支持部分字段更新）' })
  @ApiOkResponse({ type: SafeUserDto })
  @ApiBadRequestResponse({
    description: '参数校验失败或空请求体',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录、令牌失效或账号已禁用',
    type: ApiErrorResponseDto,
  })
  updateProfile(
    @Body() dto: UpdateProfileDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<SafeUserDto> {
    return this.userService.updateProfile(user.userId, dto);
  }

  @Post('me/avatar')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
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
  @ApiOperation({ summary: '上传并更新当前登录用户头像' })
  @ApiOkResponse({ type: SafeUserDto })
  @ApiBadRequestResponse({
    description: '缺少文件或图片格式/魔数不合法',
    type: ApiErrorResponseDto,
  })
  @ApiPayloadTooLargeResponse({
    description: '图片超过大小限制',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录、令牌失效或账号已禁用',
    type: ApiErrorResponseDto,
  })
  uploadSelfAvatar(
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<SafeUserDto> {
    return this.userService.uploadSelfAvatar(user.userId, file);
  }

  @Post('me/password')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: '修改当前登录用户密码（兼容历史 MD5 校验）' })
  @ApiOkResponse({ type: PasswordUpdatedResponseDto })
  @ApiBadRequestResponse({
    description: '当前密码错误、新旧密码相同或参数校验失败',
    type: ApiErrorResponseDto,
  })
  @ApiConflictResponse({
    description: '密码已被并发修改或重置，请重试',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录、令牌失效或账号已禁用',
    type: ApiErrorResponseDto,
  })
  changePassword(
    @Body() dto: ChangePasswordDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PasswordUpdatedResponseDto> {
    return this.userService.changePassword(user.userId, dto);
  }

  @Public()
  @Post('password-reset/request')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '申请找回密码（向绑定邮箱发送一次性重置链接，防账号枚举）',
  })
  @ApiOkResponse({ type: PasswordResetRequestedResponseDto })
  @ApiBadRequestResponse({
    description: '参数校验失败',
    type: ApiErrorResponseDto,
  })
  requestPasswordReset(
    @Body() dto: RequestPasswordResetDto,
  ): Promise<PasswordResetRequestedResponseDto> {
    return this.userService.requestPasswordReset(dto);
  }

  @Public()
  @Post('password-reset/confirm')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '使用一次性重置令牌确认重置密码' })
  @ApiOkResponse({ type: PasswordUpdatedResponseDto })
  @ApiBadRequestResponse({
    description: '重置令牌无效、已过期、已使用或新密码格式非法',
    type: ApiErrorResponseDto,
  })
  confirmPasswordReset(
    @Body() dto: ConfirmPasswordResetDto,
  ): Promise<PasswordUpdatedResponseDto> {
    return this.userService.confirmPasswordReset(dto);
  }
}
