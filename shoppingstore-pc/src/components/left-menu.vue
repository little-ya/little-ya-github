<template>
  <div>
    <div
      class="brand flex flex-row justify-center items-center bg-[#b84545] h-[55px] text-black text-[14px] font-bold italic"
    >
      <el-icon size="28px" class="mr-[5px] is-loading">
        <Loading />
      </el-icon>
      <span v-if="!isCollapseMenu">社区电商APP-后台管理</span>
    </div>
    <el-menu
      active-text-color="yellow"
      background-color="#db6c6c"
      :router="true"
      :default-active="$route.path"
      :collapse="isCollapseMenu"
      text-color="black"
      unique-opened
    >
      <template v-for="(item, index) in permissionList" :key="index">
        <el-menu-item
          v-if="item.permission_name == '首页'"
          :index="'/manager/firstPage'"
        >
          <el-icon>
            <component :is="item.icon"></component>
          </el-icon>
          <span>{{ item.permission_name }}</span>
        </el-menu-item>
        <el-sub-menu v-else :index="String(index)">
          <template #title>
            <el-icon>
              <component :is="item.icon"></component>
            </el-icon>
            <span>{{ item.permission_name }}</span>
          </template>
          <el-menu-item
            v-for="(subItem, subIndex) in item.children"
            :key="subIndex"
            :index="subItem.route_path"
          >
            <span>{{ subItem.permission_name }}</span>
          </el-menu-item>
        </el-sub-menu>
      </template>
    </el-menu>
  </div>
</template>
<script>
import { mapGetters } from "vuex";
export default {
  name: "LeftMenu",
  computed: {
    ...mapGetters(["permissionList", "isCollapseMenu"]),
  },
};
</script>
<style scoped lang="scss">
.el-menu {
  border-right: none;
}
</style>
