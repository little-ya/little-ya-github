<template>
  <page-view class="bg-gray-200 flex flex-col">
    <div
      class="h-[45px] px-[10px] w-full text-[white] box-border icon-list flex justify-between items-center"
    >
      <div class="bg-[#d8c4bb] rounded-[50%] box-border p-[3px]">
        <Icon size="20" name="arrow-left" @click="router.back()" />
      </div>
      <div class="flex items-center">
        <div class="bg-[#d8c4bb] rounded-[50%] box-border p-[3px]">
          <span class="iconfont text-[20px] icon-sousuo"></span>
        </div>
        <div class="bg-[#d8c4bb] ml-[10px] rounded-[50%] box-border p-[3px]">
          <span class="iconfont text-[20px] icon-shoucang"></span>
        </div>
        <div class="bg-[#d8c4bb] ml-[10px] rounded-[50%] box-border p-[3px]">
          <span class="iconfont text-[20px] icon-fenxiang_2"></span>
        </div>
      </div>
    </div>
    <div class="w-full h-full flex-1 overflow-auto">
      <Swipe :autoplay="3000" lazy-render>
        <Swipe-item v-for="item in productInfo.photoList" :key="item.img_url">
          <img class="w-full h-[400px]" :src="BASE_URL + item.img_url" alt="" />
        </Swipe-item>
      </Swipe>
      <div class="px-[5px]">
        <div class="bg-[white] mt-[5px] rounded-[8px]">
          <div class="p-[10px] box-border">
            <div class="mt-[10px] flex items-center">
              <div class="text-[18px]">
                ￥
                <span class="text-[28px]">{{ productInfo.product_price }}</span>
              </div>
              <span class="ml-[10px] text-[#e88184] font-bold">新人价￥53</span>
            </div>
            <div class="flex justify-between mt-[6px]">
              <div class="text-[#e88184] text-[12px]">
                <span class="border-l border-solid border-red-100">平台券</span>
                <span class="border-l border-solid border-red-100">立减6</span>
                <span class="ml-[10px] border-l border-solid border-red-100"
                  >下单减9元</span
                >
              </div>
              <Icon color="gray" name="arrow" size="14" />
            </div>
            <div class="mt-[10px]">
              {{ productInfo.product_name }}{{ productInfo.product_detail
              }}{{ productInfo.product_size }}
            </div>
            <div class="flex items-center text-[12px] text-[gray] mt-[5px]">
              <span>已售5373</span>
              <span class="mx-[5px]">|</span>
              <span>100+好评</span>
              <span class="mx-[5px]">|</span>
              <span>24小时内100+人加购</span>
            </div>
          </div>
        </div>
        <div
          class="bg-[white] mt-[8px] p-[10px] py-[15px] box-border rounded-[8px]"
        >
          <div class="flex justify-between items-center mb-[10px]">
            <span>保障</span>
            <div class="flex-1 items-center ml-[15px] savement">
              <Icon name="passed" />
              <span class="ml-[5px]">退货包运费</span>
              <Icon name="passed" class="ml-[5px]" />
              <span class="ml-[5px]">极速退款</span>
              <Icon name="passed" class="ml-[5px]" />
              <span class="ml-[5px]">7天无理由退货</span>
            </div>
            <Icon color="gray" name="arrow" size="14" />
          </div>
          <div class="flex justify-between mb-[10px]">
            <span>已选</span>
            <div class="flex-1 items-center ml-[15px] savement">
              三只松鼠大礼包猪肉铺2斤/1斤/38袋装
            </div>
            <div>
              <Icon color="gray" name="arrow" size="14" />
            </div>
          </div>
          <div class="flex justify-between">
            <span>发货</span>
            <span class="flex-1 items-center ml-[15px] savement">
              江苏南通|包邮（部分地区除外）
            </span>
            <div>
              <Icon color="gray" name="arrow" size="14" />
            </div>
          </div>
        </div>
      </div>
    </div>

    <div
      class="flex items-center h-[45px] justify-around p-[10px] box-border tab_bar bg-[white] w-full"
    >
      <div class="flex flex-col justify-center items-center">
        <img
          class="w-[20px] h-[20px] rounded-[50%]"
          src="../assets/img/03.png"
          alt=""
        />
        <span class="text-[12px]">店铺</span>
      </div>
      <div class="flex flex-col justify-center items-center">
        <span class="iconfont icon-kefu text-[20px]"></span>
        <span class="text-[12px]">客服</span>
      </div>
      <Badge :content="count">
        <div
          class="flex flex-col justify-center items-center"
          @click="router.push({ name: 'shoppingCar' })"
        >
          <span class="iconfont icon-gouwuche text-[20px]"></span>
          <span class="text-[12px]">购物车</span>
        </div>
      </Badge>
      <div>
        <Button
          class="bg-[#fef0ed] py-[6px] px-[10px] text-[14px] border-none rounded-l-[25px] text-primaryColor"
          @click="enterShoppingCar"
          >加入购物车</Button
        >
        <Button
          class="bg-primaryColor py-[6px] px-[10px] text-[14px] border-none text-[white] rounded-r-[25px]"
          @click="toPay"
          >立即购买</Button
        >
      </div>
    </div>
    <Popup
      style="height: 70%"
      v-model:show="isShowProductPopup"
      position="bottom"
      closeable
      round
    >
      <Product-count
        :id="route.params.id"
        @close-popup="isShowProductPopup = false"
        @refresh="queryData1"
      ></Product-count>
    </Popup>
  </page-view>
</template>

<script setup>
import { ref, reactive, inject, onMounted } from "vue";
import { Icon, Button, Swipe, SwipeItem, Popup, Badge } from "vant";
import { useRoute, useRouter } from "vue-router";
import userInfoStore from "@/store/userInfoStore";
import PageView from "@/components/PageView.vue";
import API from "@/API";
import ProductCount from "@/components/ProductCount.vue";
const route = useRoute();
const router = useRouter();
const _userInfoStore = userInfoStore();
const BASE_URL = inject("BASE_URL");
const productInfo = reactive({});
const payProductList = ref([]);
onMounted(() => {
  queryData();
});
const queryData = () => {
  API.productInfo.findProductById(route.params.id).then((result) => {
    Object.assign(productInfo, result.data);

    payProductList.value.push({
      ...productInfo,
    });
  });
};
// 是否展示选择商品
const isShowProductPopup = ref(false);
const enterShoppingCar = () => {
  isShowProductPopup.value = true;
};
const count = ref(0);
const pageIndex = ref(1);
const resultData = reactive({
  listData: [],
  totalCount: 0,
  pageCount: 0,
});
const queryData1 = () => {
  if (_userInfoStore.token) {
    API.shoppingCar
      .getListByPage({ pageIndex: pageIndex.value })
      .then((result) => {
        resultData.listData = result.data.listData;
        resultData.pageCount = result.data.pageCount;
        count.value = result.data.totalCount;
        pageIndex.value = result.data.pageIndex;
      });
  }
};
queryData1();

// 立即支付
const toPay = () => {
  router.push({
    name: "orderPay",
    query: {
      checkedListData: JSON.stringify(payProductList.value),
    },
  });
};
</script>
<script>
export default {
  components: { PageView },
  name: "ShoppingDetail",
};
</script>

<style lang="scss" scoped>
// .tab_bar {
//     position: fixed;
//     height: 45px;
//     bottom: 0;
// }

.icon-list {
  top: 0;
  position: fixed;
  z-index: 99;
}

.savement {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
