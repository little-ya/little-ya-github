<template>
  <el-card header="权限列表">
    <div>
      <el-button
        type="primary"
        icon="refresh"
        :loading="isLoading"
        @click="getPermissionTreeData"
        >刷新权限列表</el-button
      >
      <el-button
        type="success"
        icon="plus"
        @click="handleAdd"
        v-permission-check="'permissionInfo:add'"
        >新增权限</el-button
      >
    </div>
    <div
      class="mt-[20px]"
      v-loading="isLoading"
      element-loading-text="正在加载中..."
    >
      <!-- 显示表格 -->
      <el-table
        stripe
        :data="listData"
        row-key="id"
        default-expand-all
        height="600"
      >
        <el-table-column
          label="权限名称"
          prop="permission_name"
        ></el-table-column>
        <el-table-column label="权限类型">
          <template #default="{ row }">
            <el-tag type="danger" v-if="row.permission_type == 0">目录</el-tag>
            <el-tag type="success" v-else-if="row.permission_type == 1"
              >页面</el-tag
            >
            <el-tag type="warning" v-else-if="row.permission_type == 2"
              >按钮</el-tag
            >
          </template>
        </el-table-column>
        <el-table-column
          label="权限标识"
          prop="permission_key"
        ></el-table-column>
        <el-table-column label="图标" prop="icon"></el-table-column>
        <el-table-column label="页面路由" prop="route_path"></el-table-column>
        <el-table-column
          label="组件路由"
          prop="component_path"
        ></el-table-column>
        <el-table-column label="排序" prop="order"></el-table-column>
        <el-table-column label="权限说明" prop="marks"></el-table-column>
        <el-table-column label="操作" fixed="right" width="200">
          <template #default="{ row }">
            <el-button
              size="small"
              type="primary"
              icon="edit"
              @click="editData(row.id)"
              v-permission-check="'permissionInfo:update'"
              >编辑</el-button
            >
            <el-button
              size="small"
              type="danger"
              icon="delete"
              @click="deleteData(row.id)"
              v-permission-check="'permissionInfo:deleteById'"
              >删除</el-button
            >
          </template>
        </el-table-column>
      </el-table>
    </div>
  </el-card>
  <el-dialog
    v-model="isShowEditPermissionInfo"
    :close-on-click-modal="false"
    :close-on-press-escape="false"
    :destroy-on-close="true"
  >
    <template #header>
      <h2 class="text-[20px]">
        {{ `${this.currentEditId ? "编辑" : "新增"}权限信息` }}
      </h2>
    </template>
    <edit-permission-info
      :current-edit-id="currentEditId"
      @close-dialog="isShowEditPermissionInfo = false"
      @refresh="getPermissionTreeData"
    ></edit-permission-info>
  </el-dialog>
</template>
<script>
import API from "@/API";
import EditPermissionInfo from "./EditPermissionInfo.vue";
export default {
  name: "PermissionInfoList",
  components: {
    EditPermissionInfo,
  },
  emits: ["close-dialog"],
  data() {
    return {
      isShowAddPermissionInfo: false,
      listData: [],
      isLoading: false,
      isShowEditPermissionInfo: false,
      currentEditId: "",
    };
  },
  created() {
    this.getPermissionTreeData();
  },
  methods: {
    getPermissionTreeData() {
      this.isLoading = true;
      API.permissionInfo
        .getPermissionTreeData()
        .then((result) => {
          this.listData = result.data;
        })
        .finally(() => {
          this.isLoading = false;
        });
    },
    deleteData(id) {
      ElMessageBox.confirm("确定删除该权限吗？", "提示", {
        confirmButtonText: "确定",
        cancelButtonText: "取消",
        type: "warning",
      })
        .then(() => {
          // 删除成功后重新渲染页面
          API.permissionInfo.deleteById(id).then((result) => {
            ElMessage.success("删除成功");
            this.getPermissionTreeData();
          });
        })
        .catch(() => {});
    },
    editData(id) {
      this.isShowEditPermissionInfo = true;
      this.currentEditId = id;
    },
    handleAdd() {
      this.isShowEditPermissionInfo = true;
      this.currentEditId = "";
    },
  },
};
</script>
<style scoped></style>
