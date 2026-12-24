import {
  Body,
  Controller,
  Delete,
  Get,
  Patch,
  Post,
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
import { Public } from '../../auth/decorators/public.decorator.js';
import type { AuthenticatedUser } from '../../auth/types/auth-user.interface.js';
import { PositiveIntParam } from '../../common/decorators/positive-int-param.decorator.js';
import { ApiErrorResponseDto } from '../../common/dto/api-error-response.dto.js';
import {
  ClassificationItemDto,
  ClassificationPageResponseDto,
  ClassificationTreeNodeDto,
  DeleteClassificationResponseDto,
} from '../dto/classification-response.dto.js';
import { CreateClassificationDto } from '../dto/create-classification.dto.js';
import { QueryClassificationDto } from '../dto/query-classification.dto.js';
import { UpdateClassificationDto } from '../dto/update-classification.dto.js';
import { ClassificationService } from '../services/classification.service.js';

@ApiTags('classifications')
@Controller('classifications')
export class ClassificationController {
  constructor(private readonly classificationService: ClassificationService) {}

  @Public()
  @Get('tree')
  @ApiOperation({ summary: '获取完整有效商品分类树（按 sort、id 升序）' })
  @ApiOkResponse({ type: [ClassificationTreeNodeDto] })
  getTree(): Promise<ClassificationTreeNodeDto[]> {
    return this.classificationService.getTree();
  }

  @Public()
  @Get()
  @ApiOperation({ summary: '分页查询商品分类列表' })
  @ApiOkResponse({ type: ClassificationPageResponseDto })
  @ApiBadRequestResponse({
    description: '查询参数非法或互斥',
    type: ApiErrorResponseDto,
  })
  findPage(
    @Query() query: QueryClassificationDto,
  ): Promise<ClassificationPageResponseDto> {
    return this.classificationService.findPage(query);
  }

  @Public()
  @Get(':id')
  @ApiParam({ name: 'id', type: 'integer', description: '商品分类正整数 ID' })
  @ApiOperation({ summary: '查询单个商品分类详情' })
  @ApiOkResponse({ type: ClassificationItemDto })
  @ApiBadRequestResponse({
    description: '分类 ID 格式非法',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '商品分类不存在',
    type: ApiErrorResponseDto,
  })
  findById(@PositiveIntParam('id') id: number): Promise<ClassificationItemDto> {
    return this.classificationService.findById(id);
  }

  @Post()
  @ApiBearerAuth()
  @Permissions('productClassfication:add')
  @ApiOperation({ summary: '新增商品分类' })
  @ApiCreatedResponse({ type: ClassificationItemDto })
  @ApiBadRequestResponse({
    description: '参数校验失败或父分类不存在',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: '缺少 productClassfication:add 权限',
    type: ApiErrorResponseDto,
  })
  create(
    @Body() dto: CreateClassificationDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ClassificationItemDto> {
    return this.classificationService.create(dto, user.userId);
  }

  @Patch(':id')
  @ApiBearerAuth()
  @Permissions('productClassfication:update')
  @ApiParam({ name: 'id', type: 'integer', description: '商品分类正整数 ID' })
  @ApiOperation({ summary: '更新商品分类（含父级调整与防环校验）' })
  @ApiOkResponse({ type: ClassificationItemDto })
  @ApiBadRequestResponse({
    description: '参数非法、父分类不存在或构成循环引用',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '商品分类不存在',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: '缺少 productClassfication:update 权限',
    type: ApiErrorResponseDto,
  })
  update(
    @PositiveIntParam('id') id: number,
    @Body() dto: UpdateClassificationDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ClassificationItemDto> {
    return this.classificationService.update(id, dto, user.userId);
  }

  @Delete(':id')
  @ApiBearerAuth()
  @Permissions('productClassfication:deleteById')
  @ApiParam({ name: 'id', type: 'integer', description: '商品分类正整数 ID' })
  @ApiOperation({ summary: '软删除商品分类（存在子分类或关联商品时拒绝）' })
  @ApiOkResponse({ type: DeleteClassificationResponseDto })
  @ApiBadRequestResponse({
    description: '分类 ID 格式非法',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '商品分类不存在',
    type: ApiErrorResponseDto,
  })
  @ApiConflictResponse({
    description: '存在未删除子分类或关联商品',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: '缺少 productClassfication:deleteById 权限',
    type: ApiErrorResponseDto,
  })
  remove(
    @PositiveIntParam('id') id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<DeleteClassificationResponseDto> {
    return this.classificationService.remove(id, user.userId);
  }
}
