import { Module } from '@nestjs/common';
import { CartController } from './controllers/cart.controller.js';
import { CartRepository } from './repositories/cart.repository.js';
import { CartService } from './services/cart.service.js';

@Module({
  controllers: [CartController],
  providers: [CartService, CartRepository],
  exports: [CartService],
})
export class CartModule {}
