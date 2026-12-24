import {
  Controller,
  Delete,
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
import { ApiErrorResponseDto } from '../../common/dto/api-error-response.dto.js';
import {
  AdminOrderDetailDto,
  AdminOrderPageResponseDto,
  DeleteOrderResponseDto,
} from '../dto/order-response.dto.js';
import { QueryAdminOrderDto } from '../dto/query-admin-order.dto.js';
import { ParseOrderNoPipe } from '../pipes/parse-order-no.pipe.js';
import { OrderService } from '../services/order.service.js';

@ApiTags('admin-orders')
@ApiBearerAuth()
@Controller('admin/orders')
export class AdminOrderController {
  constructor(private readonly orderService: OrderService) {}

  @Get()
  @Permissions('orderInfo:getListByPage')
  @ApiOperation({ summary: '管理端分页查询全量订单' })
  @ApiOkResponse({ type: AdminOrderPageResponseDto })
  @ApiBadRequestResponse({
    description: '查询参数非法',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: '缺少 orderInfo:getListByPage 权限',
    type: ApiErrorResponseDto,
  })
  findPage(
    @Query() query: QueryAdminOrderDto,
  ): Promise<AdminOrderPageResponseDto> {
    return this.orderService.findAdminPage(query);
  }

  @Get(':orderNo')
  @Permissions('orderInfo:getListByPage')
  @ApiParam({ name: 'orderNo', type: 'string', description: '对外订单号' })
  @ApiOperation({ summary: '管理端按订单号查询订单详情' })
  @ApiOkResponse({ type: AdminOrderDetailDto })
  @ApiBadRequestResponse({
    description: '订单号格式无效',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '订单不存在',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: '缺少 orderInfo:getListByPage 权限',
    type: ApiErrorResponseDto,
  })
  findByOrderNo(
    @Param('orderNo', ParseOrderNoPipe) orderNo: string,
  ): Promise<AdminOrderDetailDto> {
    return this.orderService.findAdminByOrderNo(orderNo);
  }

  @Post(':orderNo/ship')
  @HttpCode(HttpStatus.OK)
  @Permissions('orderInfo:update')
  @ApiParam({ name: 'orderNo', type: 'string', description: '对外订单号' })
  @ApiOperation({ summary: '管理端发货（待发货 → 已发货，记录 ship_at）' })
  @ApiOkResponse({ type: AdminOrderDetailDto })
  @ApiBadRequestResponse({
    description: '订单号格式无效',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '订单不存在',
    type: ApiErrorResponseDto,
  })
  @ApiConflictResponse({
    description: '当前订单状态不允许发货',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: '缺少 orderInfo:update 权限',
    type: ApiErrorResponseDto,
  })
  ship(
    @Param('orderNo', ParseOrderNoPipe) orderNo: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AdminOrderDetailDto> {
    return this.orderService.shipByAdmin(user.userId, orderNo);
  }

  @Post(':orderNo/cancel')
  @HttpCode(HttpStatus.OK)
  @Permissions('orderInfo:update')
  @ApiParam({ name: 'orderNo', type: 'string', description: '对外订单号' })
  @ApiOperation({
    summary:
      '管理端取消订单（待付款/待发货 → 已取消，记录 cancel_at 并回补库存）',
  })
  @ApiOkResponse({ type: AdminOrderDetailDto })
  @ApiBadRequestResponse({
    description: '订单号格式无效',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '订单不存在',
    type: ApiErrorResponseDto,
  })
  @ApiConflictResponse({
    description: '当前订单状态不允许取消',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: '缺少 orderInfo:update 权限',
    type: ApiErrorResponseDto,
  })
  cancel(
    @Param('orderNo', ParseOrderNoPipe) orderNo: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AdminOrderDetailDto> {
    return this.orderService.cancelByAdmin(user.userId, orderNo);
  }

  @Delete(':orderNo')
  @Permissions('orderInfo:deleteById')
  @ApiParam({ name: 'orderNo', type: 'string', description: '对外订单号' })
  @ApiOperation({
    summary: '管理端软删除终态订单及明细（仅限已取消/已完成/已退货）',
  })
  @ApiOkResponse({ type: DeleteOrderResponseDto })
  @ApiBadRequestResponse({
    description: '订单号格式无效',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '订单不存在',
    type: ApiErrorResponseDto,
  })
  @ApiConflictResponse({
    description: '非终态订单不允许直接删除',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  @ApiForbiddenResponse({
    description: '缺少 orderInfo:deleteById 权限',
    type: ApiErrorResponseDto,
  })
  remove(
    @Param('orderNo', ParseOrderNoPipe) orderNo: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<DeleteOrderResponseDto> {
    return this.orderService.removeByAdmin(user.userId, orderNo);
  }
}
