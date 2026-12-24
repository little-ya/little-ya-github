import { ApiProperty } from '@nestjs/swagger';

export class ApiErrorResponseDto {
  @ApiProperty({
    example: 400,
    description: '非零错误码（与 HTTP 状态码一致；成功响应为 0）',
  })
  code!: number;

  @ApiProperty({
    type: 'object',
    nullable: true,
    example: null,
    additionalProperties: false,
    description: '错误响应固定返回 null，与成功响应保持 3 字段对称',
  })
  data!: null;

  @ApiProperty({
    example: '参数校验失败',
    description:
      '面向调用方的可读错误提示（500 异常已脱敏，排查详情见 x-request-id 关联日志）',
  })
  message!: string;
}
