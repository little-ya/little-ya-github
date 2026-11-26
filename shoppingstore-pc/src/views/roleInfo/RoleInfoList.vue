<!--
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2024-01-21 10:35:57
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2024-02-07 14:31:53
 * @FilePath: \shoppingstore-pc\src\views\roleInfo\RoleInfoList.vue
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
-->
<template>
  <el-card header="角色信息">
    <el-form inline>
      <el-form-item label="角色名称">
        <el-input
          placeholder="请输入角色名称查询"
          v-model="searchParams.role_name"
        ></el-input>
      </el-form-item>
      <el-form-item>
        <el-button
          type="primary"
          icon="search"
          @click="searchPage"
          :loading="isLoading"
          >查询</el-button
        >
        <el-button
          type="success"
          icon="plus"
          @click="isShowAddRoleInfo = true"
          v-permission-check="'roleInfo:add'"
          >新增角色</el-button
        >
      </el-form-item>
    </el-form>
    <div v-loading="isLoading" element-loading-text="正在加载中...">
      <!-- 显示表格 -->
      <el-table border stripe :data="listData" height="600">
        <el-table-column
          label="ID"
          prop="id"
          width="90"
          align="center"
        ></el-table-column>
        <el-table-column label="角色名称" prop="role_name"></el-table-column>
        <el-table-column label="创建时间">
          <template #default="{ row }">
            {{ formDate(row.create_at) }}
          </template>
        </el-table-column>
        <el-table-column label="修改时间">
          <template #default="{ row }">
            {{ formDate(row.update_at) }}
          </template>
        </el-table-column>
        <el-table-column label="操作" fixed="right" width="270">
          <template #default="{ row }">
            <el-button
              type="primary"
              size="small"
              icon="edit"
              @click="editData(row.id)"
              v-permission-check="'roleInfo:update'"
              >编辑</el-button
            >
            <el-button
              type="danger"
              size="small"
              icon="delete"
              @click="deleteData(row.id)"
              v-permission-check="'roleInfo:deleteById'"
              >删除</el-button
            >
            <el-button
              size="small"
              type="success"
              icon="stamp"
              @click="assignPermission(row.id)"
              v-permission-check="'rolePermissionInfo:savePermission'"
              >授予权限</el-button
            >
          </template>
        </el-table-column>
      </el-table>
    </div>
    <div class="flex flex-row justify-between items-center mt-[20px]">
      <p class="text-[12px]">
        当前第{{ searchParams.pageIndex }}页，共{{ pageCount }}页，共{{
          totalCount
        }}条
      </p>
      <el-pagination
        background
        layout="prev, pager, next"
        :current-page="searchParams.pageIndex"
        @current-change="pageChange"
        :total="totalCount"
      />
    </div>
  </el-card>
  <!-- 新增弹出的模态框 -->
  <el-dialog
    v-model="isShowAddRoleInfo"
    :close-on-click-modal="false"
    :close-on-press-escape="false"
    :destroy-on-close="true"
  >
    <template #header>
      <h2 class="text-[20px]">新增角色信息</h2>
    </template>
    <add-role-info
      @close-dialog="isShowAddRoleInfo = false"
      @refresh="getListByPage"
    ></add-role-info>
  </el-dialog>
  <el-dialog
    v-model="isShowEditRoleInfo"
    :close-on-click-modal="false"
    :close-on-press-escape="false"
    :destroy-on-close="true"
  >
    <template #header>
      <h2 class="text-[20px]">编辑角色信息</h2>
    </template>
    <edit-role-info
      :current-edit-id="currentEditId"
      @close-dialog="isShowEditRoleInfo = false"
      @refresh="getListByPage"
    ></edit-role-info>
  </el-dialog>
  <el-dialog
    v-model="isShowAssignPermissionInfo"
    :close-on-click-modal="false"
    :close-on-press-escape="false"
    :destroy-on-close="true"
  >
    <template #header>
      <h2 class="text-[20px]">角色权限</h2>
    </template>
    <assign-permission
      :current-assign-role-id="currentAssignRoleId"
      @close-dialog="isShowAssignPermissionInfo = false"
    ></assign-permission>
  </el-dialog>
</template>
<script>
import formDate from "@/utils/formDate";
import API from "@/API";
import AddRoleInfo from "./AddRoleInfo.vue";
import EditRoleInfo from "./EditRoleInfo.vue";
import AssignPermission from "./AssignPermission.vue";
import { ElMessage, ElMessageBox } from "element-plus";
export default {
  name: "RoleInfoList",
  data() {
    return {
      searchParams: {
        role_name: "",
        pageIndex: 1,
      },
      listData: [],
      totalCount: 0,
      pageCount: 0,
      isLoading: false,
      isShowAddRoleInfo: false,
      isShowEditRoleInfo: false,
      currentEditId: null,
      isShowAssignPermissionInfo: false,
      currentAssignRoleId: null,
    };
  },
  created() {
    this.getListByPage();
  },
  methods: {
    getListByPage() {
      this.isLoading = true;
      API.roleInfo
        .getListByPage(this.searchParams)
        .then((result) => {
          console.log(result);
          this.totalCount = result.data.totalCount;
          this.pageCount = result.data.pageCount;
          this.listData = result.data.listData;
        })
        .finally(() => {
          this.isLoading = false;
        });
    },
    formDate,
    pageChange(newpageIndex) {
      this.searchParams.pageIndex = newpageIndex;
      this.getListByPage();
    },
    searchPage() {
      this.searchParams.pageIndex = 1;
      this.getListByPage();
    },
    deleteData(id) {
      ElMessageBox.confirm("确定删除该角色吗？", "提示", {
        confirmButtonText: "确定",
        cancelButtonText: "取消",
        type: "warning",
      })
        .then(() => {
          // 删除成功后重新渲染页面
          API.roleInfo.deleteById(id).then((result) => {
            ElMessage.success("删除成功");
            this.getListByPage();
          });
        })
        .catch(() => {});
    },
    editData(id) {
      this.isShowEditRoleInfo = true;
      this.currentEditId = id;
      console.log(this.currentEditId);
    },
    assignPermission(id) {
      this.currentAssignRoleId = id;
      this.isShowAssignPermissionInfo = true;
    },
  },
  components: {
    AddRoleInfo,
    EditRoleInfo,
    AssignPermission,
  },
};
</script>
<style lang="scss" scoped>
</style>