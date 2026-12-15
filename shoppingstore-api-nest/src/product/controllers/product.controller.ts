import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { Public } from '../../auth/decorators/public.decorator.js';
import type { AuthenticatedUser } from '../../auth/types/auth-user.interface.js';
import { ParsePositiveIntPipe } from '../../common/pipes/parse-positive-int.pipe.js';
import {
  CreateProductDto,
  MAX_PRODUCT_PHOTOS,
} from '../dto/create-product.dto.js';
import {
  DeleteProductPhotoResponseDto,
  DeleteProductResponseDto,
  ProductItemDto,
  ProductPageResponseDto,
  ProductPhotoDto,
} from '../dto/product-response.dto.js';
import { QueryProductDto } from '../dto/query-product.dto.js';
import { UpdateProductDto } from '../dto/update-product.dto.js';
import { ProductService } from '../services/product.service.js';

@ApiTags('products')
@Controller('products')
export class ProductController {
  constructor(private readonly productService: ProductService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: '分页查询与模糊搜索商品列表' })
  @ApiOkResponse({ type: ProductPageResponseDto })
  @ApiBadRequestResponse({ description: '查询参数非法或价格区间倒置' })
  findPage(@Query() query: QueryProductDto): Promise<ProductPageResponseDto> {
    return this.productService.findPage(query);
  }

  @Public()
  @Get(':id')
  @ApiOperation({ summary: '查询单个商品详情（含有效分类与有效图片）' })
  @ApiOkResponse({ type: ProductItemDto })
  @ApiNotFoundResponse({ description: '商品不存在' })
  findById(
    @Param('id', ParsePositiveIntPipe) id: number,
  ): Promise<ProductItemDto> {
    return this.productService.findById(id);
  }

  @Post()
  @ApiBearerAuth()
  @Permissions('productInfo:add')
  @ApiOperation({ summary: '新增商品（支持可选初始图片地址列表）' })
  @ApiCreatedResponse({ type: ProductItemDto })
  @ApiBadRequestResponse({ description: '参数校验失败或所属分类不存在' })
  @ApiUnauthorizedResponse({ description: '未登录或令牌失效' })
  @ApiForbiddenResponse({ description: '缺少 productInfo:add 权限' })
  create(
    @Body() dto: CreateProductDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ProductItemDto> {
    return this.productService.create(dto, user.userId);
  }

  @Patch(':id')
  @ApiBearerAuth()
  @Permissions('productInfo:update')
  @ApiOperation({ summary: '更新商品信息' })
  @ApiOkResponse({ type: ProductItemDto })
  @ApiBadRequestResponse({ description: '参数校验失败、空请求体或分类不存在' })
  @ApiNotFoundResponse({ description: '商品不存在' })
  @ApiUnauthorizedResponse({ description: '未登录或令牌失效' })
  @ApiForbiddenResponse({ description: '缺少 productInfo:update 权限' })
  update(
    @Param('id', ParsePositiveIntPipe) id: number,
    @Body() dto: UpdateProductDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ProductItemDto> {
    return this.productService.update(id, dto, user.userId);
  }

  @Delete(':id')
  @ApiBearerAuth()
  @Permissions('productInfo:deleteById')
  @ApiOperation({ summary: '软删除商品并级联软删除关联图片' })
  @ApiOkResponse({ type: DeleteProductResponseDto })
  @ApiNotFoundResponse({ description: '商品不存在' })
  @ApiUnauthorizedResponse({ description: '未登录或令牌失效' })
  @ApiForbiddenResponse({ description: '缺少 productInfo:deleteById 权限' })
  remove(
    @Param('id', ParsePositiveIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<DeleteProductResponseDto> {
    return this.productService.remove(id, user.userId);
  }

  @Post(':id/photos')
  @ApiBearerAuth()
  @Permissions('productInfo:update')
  @UseInterceptors(FilesInterceptor('files', MAX_PRODUCT_PHOTOS))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['files'],
      properties: {
        files: {
          type: 'array',
          items: { type: 'string', format: 'binary' },
          description: '商品图片文件（JPEG/PNG/GIF/WebP，单次最多 9 张）',
        },
      },
    },
  })
  @ApiOperation({ summary: '上传商品图片（单次最多 9 张）' })
  @ApiCreatedResponse({ type: [ProductPhotoDto] })
  @ApiBadRequestResponse({ description: '缺少文件或图片格式/魔数不合法' })
  @ApiNotFoundResponse({ description: '商品不存在' })
  @ApiPayloadTooLargeResponse({ description: '图片超过大小限制' })
  @ApiUnauthorizedResponse({ description: '未登录或令牌失效' })
  @ApiForbiddenResponse({ description: '缺少 productInfo:update 权限' })
  uploadPhotos(
    @Param('id', ParsePositiveIntPipe) id: number,
    @UploadedFiles() files: Express.Multer.File[] | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ProductPhotoDto[]> {
    return this.productService.uploadPhotos(id, files, user.userId);
  }

  @Delete(':id/photos/:photoId')
  @ApiBearerAuth()
  @Permissions('productInfo:update')
  @ApiOperation({ summary: '软删除商品单张图片' })
  @ApiOkResponse({ type: DeleteProductPhotoResponseDto })
  @ApiNotFoundResponse({ description: '商品或图片不存在' })
  @ApiUnauthorizedResponse({ description: '未登录或令牌失效' })
  @ApiForbiddenResponse({ description: '缺少 productInfo:update 权限' })
  removePhoto(
    @Param('id', ParsePositiveIntPipe) id: number,
    @Param('photoId', ParsePositiveIntPipe) photoId: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<DeleteProductPhotoResponseDto> {
    return this.productService.removePhoto(id, photoId, user.userId);
  }
}
