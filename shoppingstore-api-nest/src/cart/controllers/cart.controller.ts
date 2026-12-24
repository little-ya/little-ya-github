import { Body, Controller, Delete, Get, Patch, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../../auth/types/auth-user.interface.js';
import { PositiveIntParam } from '../../common/decorators/positive-int-param.decorator.js';
import { ApiErrorResponseDto } from '../../common/dto/api-error-response.dto.js';
import { AddCartItemDto } from '../dto/add-cart-item.dto.js';
import {
  CartItemDto,
  CartSummaryDto,
  DeleteCartItemResponseDto,
} from '../dto/cart-response.dto.js';
import { UpdateCartItemDto } from '../dto/update-cart-item.dto.js';
import { CartService } from '../services/cart.service.js';

@ApiTags('cart')
@ApiBearerAuth()
@Controller('cart')
export class CartController {
  constructor(private readonly cartService: CartService) {}

  @Get()
  @ApiOperation({ summary: '查询当前登录用户购物车列表与勾选汇总' })
  @ApiOkResponse({ type: CartSummaryDto })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  getCart(@CurrentUser() user: AuthenticatedUser): Promise<CartSummaryDto> {
    return this.cartService.getCart(user.userId);
  }

  @Post('items')
  @ApiOperation({ summary: '加入购物车（同商品自动合并累加数量并默认勾选）' })
  @ApiCreatedResponse({ type: CartItemDto })
  @ApiBadRequestResponse({
    description: '参数校验失败、商品不存在/已下架或超过单品数量上限',
    type: ApiErrorResponseDto,
  })
  @ApiConflictResponse({
    description: '累加数量超过商品当前库存',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  addItem(
    @Body() dto: AddCartItemDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CartItemDto> {
    return this.cartService.addItem(user.userId, dto);
  }

  @Patch('items/:id')
  @ApiParam({ name: 'id', type: 'integer', description: '购物车项正整数 ID' })
  @ApiOperation({ summary: '修改购物车项数量或勾选状态' })
  @ApiOkResponse({ type: CartItemDto })
  @ApiBadRequestResponse({
    description: '参数非法、空请求体或对应商品已下架',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '购物车商品不存在',
    type: ApiErrorResponseDto,
  })
  @ApiConflictResponse({
    description: '修改后数量超过商品当前库存',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  updateItem(
    @PositiveIntParam('id') id: number,
    @Body() dto: UpdateCartItemDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CartItemDto> {
    return this.cartService.updateItem(user.userId, id, dto);
  }

  @Delete('items/:id')
  @ApiParam({ name: 'id', type: 'integer', description: '购物车项正整数 ID' })
  @ApiOperation({ summary: '移除单条购物车项（软删除）' })
  @ApiOkResponse({ type: DeleteCartItemResponseDto })
  @ApiBadRequestResponse({
    description: '购物车项 ID 格式非法',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '购物车商品不存在',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  removeItem(
    @PositiveIntParam('id') id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<DeleteCartItemResponseDto> {
    return this.cartService.removeItem(user.userId, id);
  }
}
