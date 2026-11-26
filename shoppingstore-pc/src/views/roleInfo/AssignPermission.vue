<!--
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2024-01-21 10:35:57
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2024-02-07 09:08:28
 * @FilePath: \shoppingstore-pc\src\views\roleInfo\AssignPermission.vue
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
-->
<template>
  <div v-loading="isLoading" element-loading-text="正在加载数据...">
    <el-tree
      ref="elTree"
      style="height: 500px; overflow-y: auto"
      :data="permissionTreeData"
      node-key="id"
      show-checkbox
      default-expand-all
      check-strictly
      :default-checked-keys="defaultCheckedKeys"
    />
    <div class="mt-[10px]">
      <el-button type="primary" :loading="isSubmit" @click="saveData"
        >保存数据</el-button
      >
      <el-button type="warning" @click="$emit('close-dialog')">关闭</el-button>
    </div>
  </div>
</template>
<script>
import API from "@/API";
import { ElMessage } from "element-plus";
export default {
  name: "AssignPermission",
  emits: ["close-dialog"],
  props: {
    currentAssignRoleId: {
      required: true,
      type: Number,
    },
  },
  data() {
    return {
      permissionTreeData: [],
      defaultCheckedKeys: [],
      isLoading: true,
      isSubmit: false,
    };
  },
  created() {
    this.initData();
  },
  methods: {
    getPermissionTreeData() {
      return API.permissionInfo.getPermissionTreeData().then((result) => {
        this.permissionTreeData = result.data;
        return Promise.resolve();
      });
    },
    getPermissionListByRoleId(role_id) {
      return API.rolePermissionInfo
        .getPermissionListByRoleId(role_id)
        .then((result) => {
          this.defaultCheckedKeys = result.data.map(
            (item) => item.permission_id
          );
          console.log(this.defaultCheckedKeys);
          return Promise.resolve();
        });
    },
    initData() {
      this.isLoading = true;
      Promise.all([
        this.getPermissionTreeData(),
        this.getPermissionListByRoleId(this.currentAssignRoleId),
      ]).finally(() => {
        this.isLoading = false;
      });
    },
    saveData() {
      // keys就是选中的权限id,也就是permission_key
      this.isSubmit = true;
      let keys = this.$refs.elTree.getCheckedKeys();
      API.rolePermissionInfo
        .savePermission(this.currentAssignRoleId, keys)
        .then((result) => {
          ElMessage.success("保存成功");
          this.$emit("close-dialog");
        })
        .finally(() => {
          this.isSubmit = false;
        });
    },
  },
};
</script>
<style scoped></style>