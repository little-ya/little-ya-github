<template>
  <page-view class="flex flex-col px-[10px] box-border">
    <div class="h-[45px] flex items-center">
      <div class="flex-1">
        <Search
          @focus="router.push({ name: 'search' })"
          v-model="keyword"
          shape="round"
          placeholder="请输入搜索关键词"
        />
      </div>
      <div>
        <Icon size="26" name="ellipsis" @click="isShareShow = true" />
      </div>
    </div>
    <PullRefresh
      v-model="refreshing"
      @refresh="onRefresh"
      class="h-full overflow-auto"
      ref="currentList"
    >
      <List
        v-model:loading="isLoading"
        :finished="resultData.pageCount <= pageIndex"
        finished-text="没有更多数据了"
        @load="loadNextPage"
      >
        <div class="flex-1 overflow-auto mt-[10px]">
          <div class="flex justify-between">
            <div
              @click="router.push({ name: 'myOrder' })"
              class="flex items-center border-1 border-solid border-gray-100 box-border text-[16px] rounded-[5px] pr-[60px] pl-[20px] py-[10px]"
            >
              <Icon size="26" name="orders-o" />
              <span class="ml-[10px]">我的订单</span>
            </div>
            <div
              @click="router.push({ name: 'shoppingCar' })"
              class="flex items-center border-1 border-solid border-gray-100 box-border text-[16px] rounded-[5px] px-[20px] pr-[60px] py-[10px]"
            >
              <Icon size="26" name="cart-o" />
              <span class="ml-[10px]">购物车</span>
            </div>
          </div>
        </div>
        <keep-alive>
          <div class="shopping-list">
            <shopping-item
              v-for="item in resultData.listData"
              :key="item.id"
              :item="item"
              class="shopping-item"
            ></shopping-item>
          </div>
        </keep-alive>
      </List>
    </PullRefresh>
    <ShareSheet
      v-model:show="isShareShow"
      title="更多功能"
      :options="shareOption"
      @select="onShareSelect"
    ></ShareSheet>
  </page-view>
</template>

<script setup>
import ShoppingItem from "@/components/ShoppingItem.vue";
import { Empty, List, PullRefresh, Search, Icon, ShareSheet } from "vant";
import API from "@/API";
import { ref, reactive } from "vue";
import router from "@/router";

const pageIndex = ref(1);
const resultData = reactive({
  listData: [],
  totalCount: 0,
  pageCount: 0,
});

const keyword = ref("");

const isLoading = ref(true);
const queryData = () => {
  isLoading.value = true;
  return API.productInfo
    .getAllListForPage(pageIndex.value)
    .then((result) => {
      resultData.listData = result.data.listData;
      resultData.pageCount = result.data.pageCount;
      resultData.totalCount = result.data.totalCount;
      pageIndex.value = result.data.pageIndex;
    })
    .finally(() => {
      isLoading.value = false;
    });
};
queryData();

/**
 * 加载下一页
 */
const loadNextPage = () => {
  API.productInfo
    .getAllListForPage(pageIndex.value + 1)
    .then((result) => {
      resultData.listData.push(...result.data.listData);
      resultData.pageCount = result.data.pageCount;
      resultData.totalCount = result.data.totalCount;
      pageIndex.value = result.data.pageIndex;
    })
    .finally(() => {
      isLoading.value = false;
    });
};

//下拉刷新
const refreshing = ref(false);

const onRefresh = () => {
  pageIndex.value = 1;
  queryData().then(() => {
    refreshing.value = false;
  });
};

// 更多
const isShareShow = ref(false);
const shareOption = [
  { name: "购物车", icon: "cart-o" },
  { name: "订单", icon: "orders-o" },
  { name: "地址管理", icon: "location-o" },
];
const onShareSelect = (option) => {
  isShareShow.value = false;
  if (option.name === "购物车") {
    router.push({ name: "shoppingCar" });
  } else if (option.name === "订单") {
    router.push({ name: "myOrder" });
  } else if (option.name === "地址管理") {
    router.push({ name: "addressList" });
  }
};
</script>

<script>
export default {
  name: "Shopping",
};
</script>
<style lang="scss" scoped>
.shopping-list {
  -moz-column-count: 2; /* Firefox */
  -webkit-column-count: 2; /* Safari and Chrome */
  column-count: 2;
  column-gap: 10px;
}
</style>
