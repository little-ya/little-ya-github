<!--
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2024-01-21 10:35:45
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2024-04-10 16:58:45
 * @FilePath: \shoppingstore-app\src\views\FirstPage.vue
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
-->
<template>
  <page-view class="flex flex-col">
    <div class="h-[45px]">
      <Tabs v-model:active="tabActive">
        <Tab
          :title="item.category_name"
          v-for="item in AllCategoryList"
          :key="item.id"
        ></Tab>
      </Tabs>
    </div>
    <div class="flex-1 overflow-auto">
      <template v-for="(item, index) in AllCategoryList" :key="item.id">
        <keep-alive>
          <post-list v-if="tabActive === index" :category-id="item.id">
          </post-list>
        </keep-alive>
      </template>
    </div>
  </page-view>
</template>
<script>
export default {
  name: "ListPage",
};
</script>
<script setup>
import { Tabs, Tab, Icon } from "vant";
import { ref, watch } from "vue";
import API from "@/API";
import PostList from "../components/PostList.vue";
const tabActive = ref(-1);
const AllCategoryList = ref([]);
watch(tabActive, (newValue, oldValue) => {
  let id = AllCategoryList.value[newValue].id;
});
const getAllCategoryList = () => {
  API.categoryInfo.getAllList().then((result) => {
    AllCategoryList.value = result.data;
    tabActive.value = 0;
  });
};
getAllCategoryList();
</script>
<style scoped lang="scss">
:deep(.van-tab--active) {
  .van-tab__text {
    @apply text-primaryColor text-[16px];
  }
}

:deep(.van-tabs__nav) {
  .van-tabs__line {
    @apply bg-primaryColor;
  }
}
</style>
