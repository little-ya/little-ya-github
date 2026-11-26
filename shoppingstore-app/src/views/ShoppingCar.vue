<template>
  <page-view class="flex flex-col">
    <div
      class="h-[45px] px-[10px] box-border flex justify-between items-center"
    >
      <Icon size="18" name="arrow-left" @click="router.back()" />
      <div class="flex-1 text-[16px] font-bold flex justify-center">
        购物车({{ resultData.totalCount }})
      </div>
      <div v-if="delShow === true" class="text-[14px]" @click="delShow = false">
        完成
      </div>
      <div v-else class="text-[14px]" @click="delShow = true">管理</div>
    </div>
    <div class="flex-1 overflow-auto bg-gray-100 px-[6px]">
      <div
        class="flex items-center bg-[#f0d6a5] mt-[8px] py-[5px] rounded-[10px] px-[10px] box-border"
      >
        <span class="font-bold">火锅局</span>
        <span class="ml-[8px] flex-1 text-[12px]"
          >手把手帮你DIY火锅跨店每满300减少20元</span
        >
        <div class="text-[12px]">
          去逛逛
          <Icon name="arrow" />
        </div>
      </div>
      <Checkbox-group v-model="checkedResult" @change="checkedResultChange">
        <div
          v-for="item in resultData.listData"
          :key="item.product_id"
          class="mt-[10px] bg-[white] px-[10px] py-[15px] box-border rounded-[8px]"
        >
          <Checkbox :name="item.product_id" icon-size="16px">
            <img
              src="../assets/img/03.png"
              class="w-[16px] h-[16px] align-middle rounded-[50%]"
              alt=""
            />
            <span class="ml-[3px] text-[12px]">玲宝又饿了的店</span>
            <Icon class="align-middle ml-[3px]" size="12" name="arrow" />
          </Checkbox>

          <Checkbox :name="item.product_id" class="mt-[15px]" icon-size="16px">
            <div class="flex">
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
                  <span
                    class="text-[12px] border-1 border-solid border-gray-100"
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
                  <div v-if="isShowBtn === true">
                    <span
                      @click.stop="reduceProduct(item.product_id, item.count)"
                      class="bg-gray-400 px-[6px] rounded-[50%]"
                      >-</span
                    >
                    {{ item.count }}
                    <span
                      @click.stop="addProduct(item.product_id, item.count)"
                      class="bg-gray-400 px-[5px] rounded-[50%]"
                      >+</span
                    >
                  </div>
                  <span
                    v-else
                    @click.stop="isShowBtn = true"
                    class="border-1 rounded-[25px] px-[px] text-[12px] box-border border-solid border-gray-100"
                    >x{{ item.count }}</span
                  >
                </div>
              </div>
            </div>
          </Checkbox>
        </div>
      </Checkbox-group>
    </div>
    <div
      class="h-[55px] flex items-center justify-between px-[10px] box-border"
    >
      <Checkbox
        v-model="isCheckAll"
        @change="checkAllChange"
        :indeterminate="isIndeterminate"
        class="text-[14px] align-middle"
        icon-size="16px"
      >
        全选
      </Checkbox>
      <Button
        v-if="delShow === true"
        :disabled="checkedResult.length === 0"
        class="rounded-[25px] px-[40px] h-[30px]"
        @click="handelDel"
        >删除</Button
      >
      <div v-else class="flex text-[14px] items-center">
        总价:
        <span class="text-primaryColor">￥{{ totalPrice.toFixed(2) }}</span>
        <Button
          :disabled="checkedResult.length === 0"
          class="ml-[8px] text-[white] rounded-[25px] px-[40px] bg-primaryColor"
          @click="payment"
          >结算</Button
        >
      </div>
    </div>
  </page-view>
</template>

<script setup>
import PageView from "@/components/PageView.vue";
import {
  Icon,
  Checkbox,
  Button,
  CheckboxGroup,
  showConfirmDialog,
  showNotify,
} from "vant";
import { reactive, ref, inject } from "vue";
import { useRouter } from "vue-router";
import userInfoStore from "@/store/userInfoStore";
import API from "@/API";
const BASE_URL = inject("BASE_URL");
const router = useRouter();
const _userInfoStore = userInfoStore();
const totalPrice = ref(0);
const pageIndex = ref(1);
const resultData = reactive({
  listData: [],
  totalCount: 0,
  pageCount: 0,
});
// 复选框的数组
const list = ref([]);
// 是否显示删除
const delShow = ref(false);
// 结算的订单数据
const checkedListData = ref([]);
const queryData = () => {
  if (_userInfoStore.token) {
    API.shoppingCar
      .getListByPage({ pageIndex: pageIndex.value })
      .then((result) => {
        resultData.listData = result.data.listData;
        resultData.pageCount = result.data.pageCount;
        resultData.totalCount = result.data.totalCount;
        pageIndex.value = result.data.pageIndex;

        resultData.listData.forEach((item) => {
          list.value.push(item.product_id);
        });
        getTotalPrice();
      });
  }
};
queryData();

const deleteCurrent = (id) => {
  let index = resultData.listData.findIndex((item) => item.id === id);
  resultData.listData.splice(index, 1);
  queryData();
};

const isShowBtn = ref(false);
// 商品数量增加
const addProduct = (id, count) => {
  API.shoppingCar.add({ product_id: id, count }).then((result) => {
    count++;
  });
  queryData();
};

// 商品数量减少
const reduceProduct = (product_id, count) => {
  API.shoppingCar.reduce({ product_id: product_id }).then((result) => {
    count--;
    if (count <= 0) {
      count = 0;
      deleteCurrent(product_id);
    }
    queryData();
  });
};

// 计算总价
const getTotalPrice = () => {
  totalPrice.value = 0;
  resultData.listData.forEach((item) => {
    if (checkedResult.value.find((_item) => _item === item.product_id)) {
      totalPrice.value = totalPrice.value += item.product_price * item.count;
    }
  });
};

// 全选反选
const isCheckAll = ref(false);
const checkedResult = ref([]);
const isIndeterminate = ref(true);
const checkAllChange = (val) => {
  checkedResult.value = val ? list.value : [];
  isIndeterminate.value = false;
};
const checkedResultChange = (value) => {
  const checkedCount = value.length;
  isCheckAll.value = checkedCount === list.value.length;
  isIndeterminate.value = checkedCount > 0 && checkedCount < list.length;
  getTotalPrice();
  checkedListData.value = [];
  value.forEach((item) => {
    checkedListData.value.push(
      resultData.listData.find((_item) => _item.product_id === item)
    );
  });
};

// 结算
const payment = () => {
  router.push({
    name: "orderPay",
    query: {
      checkedListData: JSON.stringify(checkedListData.value),
    },
  });
};

// 删除
const handelDel = () => {
  showConfirmDialog({
    message: `确认将这${checkedResult.value.length}个商品删除`,
  })
    .then(() => {
      API.shoppingCar
        .delete({
          productIdList: checkedResult.value,
        })
        .then((res) => {
          showNotify({
            type: "success",
            message: "删除成功",
          });
          checkedResult.value = [];
          queryData();
        });
    })
    .catch(() => {
      console.log("用户取消了操作");
    });
};
</script>

<script>
export default {
  name: "ShoppingCar",
};
</script>

<style></style>
