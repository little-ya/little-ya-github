import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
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
import { CreateOrderDto } from '../dto/create-order.dto.js';
import {
  OrderDetailDto,
  OrderPageResponseDto,
} from '../dto/order-response.dto.js';
import { QueryOrderDto } from '../dto/query-order.dto.js';
import { ParseOrderNoPipe } from '../pipes/parse-order-no.pipe.js';
import { OrderService } from '../services/order.service.js';

@ApiTags('orders')
@ApiBearerAuth()
@Controller('orders')
export class OrderController {
  constructor(private readonly orderService: OrderService) {}

  @Post()
  @ApiOperation({
    summary: '创建订单（原子扣减库存、服务端权威计价并生成对外订单号）',
  })
  @ApiCreatedResponse({ type: OrderDetailDto })
  @ApiBadRequestResponse({
    description: '参数校验失败、重复商品、收货地址无效或商品已下架',
  })
  @ApiConflictResponse({ description: '商品库存不足' })
  @ApiUnauthorizedResponse({ description: '未登录或令牌失效' })
  create(
    @Body() dto: CreateOrderDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<OrderDetailDto> {
    return this.orderService.create(dto, user.userId);
  }

  @Get()
  @ApiOperation({ summary: '分页查询当前登录用户的订单列表' })
  @ApiOkResponse({ type: OrderPageResponseDto })
  @ApiBadRequestResponse({ description: '查询参数非法' })
  @ApiUnauthorizedResponse({ description: '未登录或令牌失效' })
  findMyOrders(
    @Query() query: QueryOrderDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<OrderPageResponseDto> {
    return this.orderService.findUserPage(user.userId, query);
  }

  @Get(':orderNo')
  @ApiParam({
    name: 'orderNo',
    type: 'string',
    description: '对外订单号（1–40 位字母数字下划线或连字符）',
  })
  @ApiOperation({ summary: '按订单号查询当前用户单笔订单详情' })
  @ApiOkResponse({ type: OrderDetailDto })
  @ApiBadRequestResponse({ description: '订单号格式无效' })
  @ApiNotFoundResponse({ description: '订单不存在' })
  @ApiUnauthorizedResponse({ description: '未登录或令牌失效' })
  findMyOrderDetail(
    @Param('orderNo', ParseOrderNoPipe) orderNo: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<OrderDetailDto> {
    return this.orderService.findUserByOrderNo(user.userId, orderNo);
  }

  @Post(':orderNo/pay')
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: 'orderNo', type: 'string', description: '对外订单号' })
  @ApiOperation({ summary: '模拟支付订单（待付款 → 待发货，记录 pay_at）' })
  @ApiOkResponse({ type: OrderDetailDto })
  @ApiBadRequestResponse({ description: '订单号格式无效' })
  @ApiNotFoundResponse({ description: '订单不存在' })
  @ApiConflictResponse({ description: '当前订单状态不允许支付' })
  @ApiUnauthorizedResponse({ description: '未登录或令牌失效' })
  pay(
    @Param('orderNo', ParseOrderNoPipe) orderNo: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<OrderDetailDto> {
    return this.orderService.pay(user.userId, orderNo);
  }

  @Post(':orderNo/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: 'orderNo', type: 'string', description: '对外订单号' })
  @ApiOperation({
    summary: '取消订单（待付款/待发货 → 已取消，记录 cancel_at 并回补库存）',
  })
  @ApiOkResponse({ type: OrderDetailDto })
  @ApiBadRequestResponse({ description: '订单号格式无效' })
  @ApiNotFoundResponse({ description: '订单不存在' })
  @ApiConflictResponse({ description: '当前订单状态不允许取消' })
  @ApiUnauthorizedResponse({ description: '未登录或令牌失效' })
  cancel(
    @Param('orderNo', ParseOrderNoPipe) orderNo: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<OrderDetailDto> {
    return this.orderService.cancelByUser(user.userId, orderNo);
  }

  @Post(':orderNo/confirm')
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: 'orderNo', type: 'string', description: '对外订单号' })
  @ApiOperation({ summary: '确认收货（已发货 → 已完成，记录 finish_at）' })
  @ApiOkResponse({ type: OrderDetailDto })
  @ApiBadRequestResponse({ description: '订单号格式无效' })
  @ApiNotFoundResponse({ description: '订单不存在' })
  @ApiConflictResponse({ description: '当前订单状态不允许确认收货' })
  @ApiUnauthorizedResponse({ description: '未登录或令牌失效' })
  confirm(
    @Param('orderNo', ParseOrderNoPipe) orderNo: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<OrderDetailDto> {
    return this.orderService.confirmReceipt(user.userId, orderNo);
  }

  @Post(':orderNo/return')
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: 'orderNo', type: 'string', description: '对外订单号' })
  @ApiOperation({
    summary: '申请退货（已发货 → 已退货，记录 return_at 并回补库存）',
  })
  @ApiOkResponse({ type: OrderDetailDto })
  @ApiBadRequestResponse({ description: '订单号格式无效' })
  @ApiNotFoundResponse({ description: '订单不存在' })
  @ApiConflictResponse({ description: '当前订单状态不允许退货' })
  @ApiUnauthorizedResponse({ description: '未登录或令牌失效' })
  returnOrder(
    @Param('orderNo', ParseOrderNoPipe) orderNo: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<OrderDetailDto> {
    return this.orderService.returnByUser(user.userId, orderNo);
  }
}
