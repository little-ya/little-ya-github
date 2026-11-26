<template>
  <page-view class="flex flex-col">
    <div
      class="h-[45px] px-[10px] box-border flex justify-between items-center"
    >
      <Icon size="18" name="arrow-left" @click="router.back()" />
      <div class="flex-1 text-[16px] font-bold flex justify-center">
        订单支付
      </div>
    </div>
    <div class="flex-1 overflow-auto bg-gray-100 px-[6px]">
      <div
        v-if="isShowAdd === true"
        class="address h-[68px] bg-white rounded-[10px] px-[10px] box-border mt-[10px] flex justify-between items-center"
      >
        <span>新建收货地址，让快递到家~</span>
        <div class="flex items-center" @click="addAddress">
          <span class="text-[14px] mr-[3px]">添加</span>
          <Icon size="14" name="arrow" color="#ececec" />
        </div>
      </div>
      <div
        v-else
        class="address h-[68px] bg-white rounded-[10px] px-[10px] box-border mt-[10px] flex justify-between items-center"
      >
        <div v-if="isShowFirst === true" class="w-[300px]">
          <div>
            <span class="pr-[5px]">{{ formData[0].receiver_name }}</span>
            <span class="telephone">{{
              formData[0].receiver_phone.replace(
                /(\d{3})\d{4}(\d{4})/,
                "$1****$2"
              )
            }}</span>
          </div>
          <div class="text-ellipsis mt-[5px] font-bold">
            {{ formData[0].province }}
            <span class="ml-[5px]">{{ formData[0].city }}</span>
            <span class="ml-[5px]">{{ formData[0].area }}</span>
            <span class="ml-[5px]">{{ formData[0].address_detail }}</span>
          </div>
        </div>

        <div
          v-else
          v-for="item in reciverAddress"
          :key="item.id"
          class="w-[300px]"
        >
          <div>
            <span class="pr-[5px]">{{ item.receiver_name }}</span>
            <span class="telephone">{{
              item.receiver_phone.replace(/(\d{3})\d{4}(\d{4})/, "$1****$2")
            }}</span>
          </div>
          <div class="text-ellipsis mt-[5px] font-bold">
            {{ item.province }}
            <span class="ml-[5px]">{{ item.city }}</span>
            <span class="ml-[5px]">{{ item.area }}</span>
            <span class="ml-[5px]">{{ item.address_detail }}</span>
          </div>
        </div>

        <Icon class="ml-20px" size="18px" name="arrow" @click="toAddressList" />
      </div>

      <div class="bg-white rounded-[10px] px-[10px] box-border mt-[10px]">
        <div
          v-for="item in listData"
          :key="item.product_id"
          class="mt-[10px] bg-[white] px-[10px] py-[15px] box-border rounded-[8px]"
        >
          <div>
            <img
              src="../assets/img/03.png"
              class="w-[16px] h-[16px] align-middle rounded-[50%]"
              alt=""
            />
            <span class="ml-[3px] text-[12px]">玲宝又饿了的店</span>
            <Icon class="align-middle ml-[3px]" size="12" name="arrow" />
          </div>
          <div class="flex mt-[10px]">
            <img
              v-lazy="BASE_URL + item.photoList[0].img_url"
              class="w-[100px] h-[100px]"
              alt=""
            />
            <div
              class="ml-[12px] flex-1 overflow-hidden flex flex-col justify-between"
            >
              <div class="font-bold text-[14px]">
                {{ item.product_name }}{{ item.product_detail }}
              </div>
              <div class="flex-1">
                <span class="text-[12px] border-1 border-solid border-gray-100"
                  >假一赔四</span
                >
                <span
                  class="text-[12px] ml-[3px] border-1 border-solid border-gray-100"
                  >极速退款</span
                >
                <span
                  class="text-[12px] ml-[3px] border-1 border-solid border-gray-100"
                  >7天无理由退款</span
                >
              </div>
              <div class="flex flex-row justify-between">
                <div class="text-[12px]">
                  ￥<span class="text-[16px]">{{ item.product_price }}</span>
                </div>

                <span
                  class="border-1 rounded-[25px] px-[px] text-[12px] box-border border-solid border-gray-100"
                  >x{{ item.count ? item.count : 1 }}</span
                >
              </div>
            </div>
          </div>
        </div>
        <div class="mt-[8px] flex justify-between text-[14px]">
          <span>配送信息</span>
          <span>48小时内发货</span>
        </div>
        <div class="mt-[8px] flex justify-between text-[14px]">
          <span>新客退货包运费</span>
          <Icon size="14" name="info-o" />
        </div>
      </div>
    </div>
    <div
      class="h-[55px] flex items-center justify-between px-[10px] box-border"
    >
      <div>
        <span class="text-[14px]">总计:</span>
        <span class="text-primaryColor font-bold"
          >￥
          <span class="text-[22px]">{{ totalPrice.toFixed(2) }}</span>
        </span>
        <span class="text-[12px] ml-[5px] text-gray-400">包邮</span>
      </div>
      <Button
        class="text-[white] rounded-[25px] box-border px-[30px] bg-primaryColor"
        :disabled="reciverAddress.length === 0"
        @click="toPay"
        >立即支付</Button
      >
    </div>
  </page-view>
</template>

<script setup>
import PageView from "@/components/PageView.vue";
import { Icon, Button, showConfirmDialog, showNotify } from "vant";
import { useRouter, useRoute } from "vue-router";
import { onMounted, reactive, ref, inject, watch } from "vue";
import API from "@/API";
const router = useRouter();
const route = useRoute();
const BASE_URL = inject("BASE_URL");
const listData = ref([]);
// 结算的商品id
const productIdList = ref([]);
// 收货地址
const reciverAddress = ref([]);
const formData = ref([]);
// 是否展示添加地址
const isShowAdd = ref(false);
// 选中的地址
const addressId = ref(0);
const totalPrice = ref(0);
// 生成订单的商品信息列表
const productList = ref([]);
watch(reciverAddress, (newVal, oldVal) => {
  if (newVal.length > 0) {
    addressId.value = newVal[0].id;
  } else {
    addressId.value = formData[0].id;
  }
});

listData.value = JSON.parse(route.query.checkedListData);
// 用户地址为空就添加地址
const addAddress = () => {
  router.push({ name: "newAddress" });
};

// 获取用户选择的地址
const getCheckedAddress = () => {
  API.userAddress.getCheckedAddress().then((res) => {
    reciverAddress.value = res.data;
    if (res.data.length === 0) {
      getDefaultAddress();
    }
  });
};
getCheckedAddress();

// 获取默认地址
const getDefaultAddress = () => {
  API.userAddress.getDefaultAddress().then((res) => {
    reciverAddress.value = res.data;
    if (res.data.length === 0) {
      getAddressList();
    }
  });
};

// 是否展示地址列表第一个
const isShowFirst = ref(false);
// 获取地址列表
const getAddressList = () => {
  API.userAddress.getAllListForUser().then((res) => {
    if (res.data.length === 0) {
      isShowAdd.value = true;
    } else {
      isShowFirst.value = true;
      formData.value = res.data;
    }
  });
};

// 计算总价
const getTotalPrice = () => {
  totalPrice.value = 0;
  const ids = [];
  const products = [];
  listData.value.forEach((item) => {
    totalPrice.value = totalPrice.value +=
      item.product_price * (item.count ? item.count : 1);
    ids.push(item.product_id ? item.product_id : "");
    products.push({
      product_id: item.product_id ? item.product_id : item.id,
      product_count: item.count ? item.count : 1,
      product_price: item.product_price,
    });
  });
  productIdList.value = ids;
  productList.value = products;
};
getTotalPrice();

// 支付
const toPay = () => {
  showConfirmDialog({
    title: "支付",
    message: "确定要支付吗？",
  })
    .then(() => {
      // 确定 支付成功 待发货状态
      const params = {
        address_id: addressId.value,
        order_total_amount: totalPrice.value,
        order_status: "1",
        productList: productList.value,
      };
      API.orderInfo.add(params).then((res) => {
        console.log("支付成功，生成订单");
        deleteShoppingCar();
        router.replace({ name: "myOrder" });
      });
    })
    .catch(() => {
      // 取消支付 待支付状态
      console.log("取消支付");
      const params = {
        address_id: addressId.value,
        order_total_amount: totalPrice.value,
        order_status: "0",
        productList: productList.value,
      };
      API.orderInfo.add(params).then((res) => {
        deleteShoppingCar();
        router.replace({ name: "myOrder" });
      });
    });
};

// 支付之后 删除购物车商品
const deleteShoppingCar = () => {
  // 直接支付没加入购物车就不用删除
  if (productIdList.value[0]) {
    API.shoppingCar
      .delete({
        productIdList: productIdList.value,
      })
      .then((res) => {
        router.replace({ name: "myOrder" });
      });
  }
};

// 新增地址
const toAddressList = () => {
  router.push({ name: "addressList" });
};
</script>
<script>
export default {
  name: "OrderPay",
};
</script>

<style lang="scss" scoped>
.address {
  position: relative;
  &::after {
    content: "";
    position: absolute;
    right: 0;
    bottom: 0;
    left: 0;
    height: 3px;
    background: repeating-linear-gradient(
      -45deg,
      pink 0,
      pink 20%,
      transparent 0,
      transparent 25%,
      skyblue 0,
      skyblue 45%,
      transparent 0,
      transparent 50%
    );
    background-size: 25%;
  }
  .text-ellipsis {
    white-space: nowrap; /* 给文本设置不换行在一行中显示 */
    overflow: hidden; /* 文本超出的部分隐藏 */
    text-overflow: ellipsis; /* 文本超出的部分用省略号代替 */
  }
}
</style>
