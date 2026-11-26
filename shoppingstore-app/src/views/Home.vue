<!--
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2024-01-21 10:35:45
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2024-03-28 08:56:51
 * @FilePath: \shoppingstore-app\src\views\Home.vue
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
-->
<template>
  <page-view class="flex flex-col">
    <div class="flex-1 overflow-auto">
      <router-view #default="{ Component }">
        <keep-alive>
          <component :is="Component"></component>
        </keep-alive>
      </router-view>
    </div>
    <Tabbar class="my-tab-bar" active-color="black" :route="true">
      <TabbarItem
        class="text-[16px] text-gray-500"
        :to="$router.resolve({ name: 'firstPage' })"
        >首页</TabbarItem
      >
      <TabbarItem
        class="text-[16px] text-gray-500"
        :to="$router.resolve({ name: 'shopping' })"
        >购物</TabbarItem
      >
      <TabbarItem @click="addPostItem">
        <template #icon>
          <div class="bg-[#ea3f49] px-[8px] py-[5px] rounded-[5px] text-white">
            <Icon name="plus" />
          </div>
        </template>
      </TabbarItem>
      <TabbarItem
        class="text-[16px] text-gray-500"
        :to="$router.resolve({ name: 'message' })"
        >消息</TabbarItem
      >
      <TabbarItem
        class="text-[16px] text-gray-500"
        :to="$router.resolve({ name: 'my' })"
        >我的</TabbarItem
      >
    </Tabbar>
  </page-view>
  <Popup
    v-model:show="isShowPopup"
    position="bottom"
    style="height: 90%"
    round
    closeable
  >
    <add-post-info
      v-if="isShowPopup"
      @close-popup="isShowPopup = false"
    ></add-post-info>
  </Popup>
</template>

<script setup>
import { Tabbar, TabbarItem, showToast, Icon, Popup } from "vant";
import { ref } from "vue";
import AddPostInfo from "@/components/AddPostInfo.vue";
const isShowPopup = ref(false);
const addPostItem = () => {
  isShowPopup.value = true;
};
</script>
<script>
export default {
  name: "Home",
};
</script>
<style lang="scss" scoped>
.van-tabbar-item {
  :deep(.van-tabbar-item__icon) {
    margin-bottom: 0;
  }
}

.my-tab-bar {
  box-shadow: 0 -5px 15px 0 lightgray;
}
</style>
