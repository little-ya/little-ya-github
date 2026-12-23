import { Module } from '@nestjs/common';
import { AdminOrderController } from './controllers/admin-order.controller.js';
import { OrderController } from './controllers/order.controller.js';
import { OrderRepository } from './repositories/order.repository.js';
import { OrderService } from './services/order.service.js';

@Module({
  controllers: [OrderController, AdminOrderController],
  providers: [OrderService, OrderRepository],
  exports: [OrderService],
})
export class OrderModule {}
