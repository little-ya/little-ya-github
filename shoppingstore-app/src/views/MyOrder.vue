<template>
  <page-view class="">
    <div
      class="h-[45px] px-[10px] box-border flex justify-between items-center"
    >
      <Icon size="18" name="arrow-left" @click="router.back()" />
      <div class="flex-1">
        <Search v-model="value" shape="round" placeholder="搜索我的订单" />
      </div>
      <div>
        <Icon size="26" name="ellipsis" />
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
        <Tabs v-model:active="active" @click-tab="onClickTab">
          <Tab class="text-gray-500" title="全部"> </Tab>
          <Tab class="text-gray-500" title="待付款"></Tab>
          <Tab class="text-gray-500" title="待发货"></Tab>
          <Tab class="text-gray-500" title="待收货"></Tab>
          <Tab class="text-gray-500" title="退货"></Tab>
        </Tabs>
        <div
          v-if="orderListData.length > 0"
          class="bg-[#f5f5f5] px-[10px] pt-[1px]"
        >
          <all-order :order-list="orderListData"></all-order>
        </div>
        <div v-else class="bg-[#f5f5f5]">
          <Empty :image-size="80" description="没有订单哦，去看看推荐商品" />
        </div>
        <div class="py-[15px] box-border text-center bg-[#f5f5f5]">
          <span>----&nbsp;&nbsp;推荐商品&nbsp;&nbsp;---</span>
        </div>
        <div class="shopping-list px-[10px]">
          <shopping-item
            v-for="item in resultData.listData"
            :key="item.id"
            :item="item"
            class="mt-[5px] shopping-item"
          ></shopping-item>
        </div>
      </List>
    </PullRefresh>
  </page-view>
</template>

<script setup>
import { Search, Icon, Tabs, Tab, List, PullRefresh, Empty } from "vant";
import PageView from "@/components/PageView.vue";
import ShoppingItem from "@/components/ShoppingItem.vue";
import AllOrder from "@/components/AllOrder.vue";
import router from "@/router";
import API from "@/API";
import { ref, reactive } from "vue";

const active = ref(0);
// 订单搜索
const value = ref("");
const pageIndex = ref(1);
const resultData = reactive({
  listData: [],
  totalCount: 0,
  pageCount: 0,
});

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

// 订单数据
const orderListData = ref([]);
// 订单列表
const getOrderList = () => {
  const params = {
    order_status: active.value === 0 ? "" : active.value - 1,
    pageIndex: 1,
  };
  API.orderInfo.getOrderListForUser(params).then((res) => {
    orderListData.value = res.data.listData;
  });
};
getOrderList();

const onClickTab = (val) => {
  getOrderList();
};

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
</script>

<script>
export default {
  components: { PageView },
  name: "MyOrder",
};
</script>

<style lang="scss" scoped>
:deep(.van-tab--active) {
  .van-tab__text {
    @apply text-black text-[16px];
  }
}

:deep(.van-tabs__nav) {
  .van-tabs__line {
    @apply bg-primaryColor;
  }
}

.shopping-list {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  grid-column-gap: 5px;
}
</style>
