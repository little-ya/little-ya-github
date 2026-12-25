import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiExtraModels,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../../auth/types/auth-user.interface.js';
import { PositiveIntParam } from '../../common/decorators/positive-int-param.decorator.js';
import { ApiErrorResponseDto } from '../../common/dto/api-error-response.dto.js';
import {
  AddressDto,
  DeleteAddressResponseDto,
} from '../dto/address-response.dto.js';
import { CreateAddressDto } from '../dto/create-address.dto.js';
import { UpdateAddressDto } from '../dto/update-address.dto.js';
import { AddressService } from '../services/address.service.js';

@ApiTags('addresses')
@ApiBearerAuth()
@ApiExtraModels(AddressDto)
@Controller('addresses')
export class AddressController {
  constructor(private readonly addressService: AddressService) {}

  @Get()
  @ApiOperation({
    summary: '查询当前登录用户全部有效收货地址列表（默认与选中优先）',
  })
  @ApiOkResponse({ type: [AddressDto] })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  findAll(@CurrentUser() user: AuthenticatedUser): Promise<AddressDto[]> {
    return this.addressService.findAll(user.userId);
  }

  @Get('default')
  @ApiOperation({
    summary: '获取当前登录用户的默认收货地址（未设置时返回 null）',
  })
  @ApiOkResponse({
    schema: {
      nullable: true,
      allOf: [{ $ref: getSchemaPath(AddressDto) }],
    },
    description: '默认收货地址；若尚未设置默认地址则 data 为 null',
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  findDefault(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AddressDto | null> {
    return this.addressService.findDefault(user.userId);
  }

  @Get('checked')
  @ApiOperation({
    summary: '获取当前登录用户选中的结算收货地址（未设置时返回 null）',
  })
  @ApiOkResponse({
    schema: {
      nullable: true,
      allOf: [{ $ref: getSchemaPath(AddressDto) }],
    },
    description: '当前选中的结算收货地址；若尚未选中则 data 为 null',
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  findChecked(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AddressDto | null> {
    return this.addressService.findChecked(user.userId);
  }

  @Get(':id')
  @ApiParam({ name: 'id', type: 'integer', description: '收货地址正整数 ID' })
  @ApiOperation({ summary: '查询当前登录用户单条收货地址详情' })
  @ApiOkResponse({ type: AddressDto })
  @ApiBadRequestResponse({
    description: '收货地址 ID 格式非法',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '收货地址不存在',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  findOne(
    @PositiveIntParam('id') id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AddressDto> {
    return this.addressService.findById(user.userId, id);
  }

  @Post()
  @ApiOperation({
    summary: '新增收货地址（设为默认或选中时同事务取消其他地址对应标记）',
  })
  @ApiCreatedResponse({ type: AddressDto })
  @ApiBadRequestResponse({
    description: '参数校验失败或收货地址数量超过上限',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  create(
    @Body() dto: CreateAddressDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AddressDto> {
    return this.addressService.create(user.userId, dto);
  }

  @Patch(':id')
  @ApiParam({ name: 'id', type: 'integer', description: '收货地址正整数 ID' })
  @ApiOperation({
    summary: '修改收货地址（支持部分字段更新与默认/选中标记切换）',
  })
  @ApiOkResponse({ type: AddressDto })
  @ApiBadRequestResponse({
    description: '参数校验失败、空请求体或地址 ID 格式非法',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '收货地址不存在',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  update(
    @PositiveIntParam('id') id: number,
    @Body() dto: UpdateAddressDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AddressDto> {
    return this.addressService.update(user.userId, id, dto);
  }

  @Post(':id/default')
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: 'id', type: 'integer', description: '收货地址正整数 ID' })
  @ApiOperation({ summary: '将指定收货地址设为默认地址（同事务取消其他默认）' })
  @ApiOkResponse({ type: AddressDto })
  @ApiBadRequestResponse({
    description: '收货地址 ID 格式非法',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '收货地址不存在',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  setDefault(
    @PositiveIntParam('id') id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AddressDto> {
    return this.addressService.setDefault(user.userId, id);
  }

  @Post(':id/check')
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: 'id', type: 'integer', description: '收货地址正整数 ID' })
  @ApiOperation({
    summary: '将指定收货地址设为当前选中结算地址（同事务取消其他选中）',
  })
  @ApiOkResponse({ type: AddressDto })
  @ApiBadRequestResponse({
    description: '收货地址 ID 格式非法',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '收货地址不存在',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  setChecked(
    @PositiveIntParam('id') id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AddressDto> {
    return this.addressService.setChecked(user.userId, id);
  }

  @Delete(':id')
  @ApiParam({ name: 'id', type: 'integer', description: '收货地址正整数 ID' })
  @ApiOperation({ summary: '删除单条收货地址（软删除，保留历史订单快照引用）' })
  @ApiOkResponse({ type: DeleteAddressResponseDto })
  @ApiBadRequestResponse({
    description: '收货地址 ID 格式非法',
    type: ApiErrorResponseDto,
  })
  @ApiNotFoundResponse({
    description: '收货地址不存在',
    type: ApiErrorResponseDto,
  })
  @ApiUnauthorizedResponse({
    description: '未登录或令牌失效',
    type: ApiErrorResponseDto,
  })
  remove(
    @PositiveIntParam('id') id: number,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<DeleteAddressResponseDto> {
    return this.addressService.remove(user.userId, id);
  }
}
