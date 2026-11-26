<template>
  <page-view class="p-[15px] box-border">
    <div class="flex">
      <img
        :src="BASE_URL + photoInfo.img_url"
        class="w-[60px] h-[60px]"
        alt=""
      />
      <div class="flex flex-col ml-[15px]">
        <div>
          ￥
          <span class="text-[20px]">{{ productInfo.product_price }}</span>
        </div>
        <div class="text-[#e88184] text-[12px] mt-[5px]">
          <span class="border-l border-solid border-red-100">平台券</span>
          <span class="border-l border-solid border-red-100">立减6</span>
        </div>
      </div>
    </div>
    <div class="absolute bottom-0 left-0 right-0 w-full px-[10px] box-border">
      <Button
        class="text-[white] w-full bg-primaryColor rounded-[25px]"
        @click="enterShoppingCar"
        >确定</Button
      >
    </div>
  </page-view>
</template>

<script setup>
import PageView from "./PageView.vue";
import { Button } from "vant";
import { defineEmits, defineProps, ref, inject } from "vue";
import API from "@/API";

import userInfoStore from "@/store/userInfoStore";
const BASE_URL = inject("BASE_URL");
const emit = defineEmits(["close-popup", "refresh"]);
const props = defineProps(["id"]);
const _userInfoStore = userInfoStore();

const productInfo = ref({});
const photoInfo = ref({});
const queryData = () => {
  API.productInfo.findProductById(props.id).then((result) => {
    console.log(result.data);
    productInfo.value = result.data;
    photoInfo.value = result.data.photoList[0];
  });
};
queryData();

// 加入购物车
const enterShoppingCar = () => {
  if (_userInfoStore.token) {
    API.shoppingCar
      .add({ product_id: productInfo.value.id, count: 1 })
      .then((result) => {
        emit("close-popup");
        emit("refresh");
      });
  }
};
</script>
<script>
export default {
  components: { PageView },
  name: "ProductCount",
};
</script>

<style></style>
