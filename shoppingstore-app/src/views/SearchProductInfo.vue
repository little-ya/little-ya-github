<template>
  <page-view class="flex flex-col px-[10px] box-border">
    <div class="h-[45px] flex items-center">
      <Icon size="18" name="arrow-left" @click="router.back()" />
      <div class="flex-1">
        <Search
          @focus="router.back()"
          v-model="keyword"
          shape="round"
          placeholder="请输入搜索关键词"
        />
      </div>
      <div>
        <Icon size="26" name="ellipsis" />
      </div>
    </div>
    <List
      v-model:loading="isLoading"
      :finished="resultData.pageCount <= pageIndex"
      finished-text="没有更多数据了"
      @load="loadNextPage"
    >
      <Tabs class="w-[50%]" v-model:active="active">
        <Tab class="text-gray-500" title="全部"></Tab>
        <Tab class="text-gray-500" title="用户"></Tab>
        <Tab class="text-gray-500" title="商品"></Tab>
      </Tabs>
      <div class="shopping-list mt-[5px]">
        <shopping-item
          v-for="item in resultData.listData"
          :key="item.id"
          :item="item"
          class="shopping-item"
        ></shopping-item>
      </div>
    </List>
  </page-view>
</template>

<script setup>
import ShoppingItem from "@/components/ShoppingItem.vue";
import { Empty, Search, Icon, Tab, Tabs, PullRefresh, List } from "vant";
import API from "@/API";
import { ref, reactive, onMounted } from "vue";
import { useRoute, useRouter } from "vue-router";
const route = useRoute();
const router = useRouter();

const pageIndex = ref(1);
const active = ref(2);
const keyword = ref("");
onMounted(() => {
  keyword.value = decodeURIComponent(route.query.searchValue);
  if (route.query.classfication_id) {
    queryData();
  } else if (route.query.searchValue) {
    queryData2();
  }
});

const resultData = reactive({
  listData: [],
  totalCount: 0,
  pageCount: 0,
});

const isLoading = ref(true);
// 商品数据
const queryData = () => {
  isLoading.value = true;
  API.productInfo
    .getListByPageForCategory({
      classfication_id: route.query.classfication_id,
      pageIndex: pageIndex.value,
    })
    .then((result) => {
      resultData.listData = result.data.listData;
      resultData.pageCount = result.data.pageCount;
      resultData.totalCount = result.data.totalCount;
      pageIndex.value = result.data.pageIndex;
      keyword.value = result.data.listData[0].product_type;
    })
    .finally(() => {
      isLoading.value = false;
    });
};

// 关键字查找商品
const queryData2 = () => {
  isLoading.value = true;
  API.productInfo
    .queryByKeyword({ keyword: keyword.value, pageIndex: pageIndex.value })
    .then((result) => {
      resultData.listData = result.data.listData;
      resultData.pageCount = result.data.pageCount;
      resultData.totalCount = result.data.totalCount;
      pageIndex.value = result.data.pageIndex;
      keyword.value = decodeURIComponent(route.query.searchValue);
    })
    .finally(() => {
      isLoading.value = false;
    });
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
</script>

<style lang="scss" scoped>
.shopping-list {
  -moz-column-count: 2; /* Firefox */
  -webkit-column-count: 2; /* Safari and Chrome */
  column-count: 2;
  column-gap: 10px;
}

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
</style>
