<!--
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2024-01-21 10:35:45
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2024-04-11 13:55:37
 * @FilePath: \shoppingstore-app\src\components\ShoppingItem.vue
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
-->
<template>
  <div
    class="rounded-[5px] overflow-hidden"
    @click="
      router.push({ name: 'shoppingDetail', params: { id: props.item.id } })
    "
  >
    <div class="mt-[5px]">
      <div>
        <img
          class="w-[100%] max-h-[200px] object-cover"
          v-lazy="BASE_URL + props.item.photoList[0].img_url"
          alt=""
        />
      </div>
      <div class="px-[5px] py-[8px]">
        <div class="product-detail text-[16px]box-border">
          {{ props.item.product_name }}
        </div>
        <div class="box-border mt-[5px]">
          <span class="font-bold text-[20px]"
            >{{ props.item.product_price }}
          </span>
          <span class="text-[12px] text-gray-400 ml-[6px] origin-price"
            >$168</span
          >
          <span class="text-[12px] text-gray-400 ml-[8px]">70人已买</span>
        </div>
        <span
          class="text-[12px] text-gray-400 border-1 border-gray-300 border-solid"
          >下单返15元</span
        >
      </div>
    </div>
  </div>
</template>

<script setup>
import { defineProps, inject } from "vue";
import { useRouter } from "vue-router";
const router = useRouter();
// 父级的变量
const props = defineProps(["item"]);
const BASE_URL = inject("BASE_URL");
</script>

<style lang="scss" scoped>
.product-detail {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.origin-price {
  text-decoration-line: line-through;
}
</style>
