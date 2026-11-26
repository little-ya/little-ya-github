<template>
  <el-card header="商品分类列表">
    <el-form inline>
      <el-form-item label="商品类型">
        <el-input
          placeholder="请输入商品类型查询"
          v-model="searchParams.product_type"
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
          v-permission-check="'productClassfication:add'"
          type="success"
          icon="plus"
          @click="isShowAddProductClassfication = true"
          >新增类型</el-button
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
        <el-table-column label="商品类型" prop="product_type"></el-table-column>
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
              v-permission-check="'productClassfication:update'"
              >编辑</el-button
            >
            <el-button
              type="danger"
              size="small"
              icon="delete"
              @click="deleteData(row.id)"
              v-permission-check="'productClassfication:deleteById'"
              >删除</el-button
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
    v-model="isShowAddProductClassfication"
    :close-on-click-modal="false"
    :close-on-press-escape="false"
    :destroy-on-close="true"
  >
    <template #header>
      <h2 class="text-[20px]">新增商品类型</h2>
    </template>
    <add-product-classfication
      @close-dialog="isShowAddProductClassfication = false"
      @refresh="getListByPage"
    ></add-product-classfication>
  </el-dialog>
  <el-dialog
    v-model="isShowEditProductClassfication"
    :close-on-click-modal="false"
    :close-on-press-escape="false"
    :destroy-on-close="true"
  >
    <template #header>
      <h2 class="text-[20px]">编辑分类信息</h2>
    </template>
    <edit-product-classfication
      :current-edit-id="currentEditId"
      @refresh="getListByPage"
      @close-dialog="isShowEditProductClassfication = false"
    ></edit-product-classfication>
  </el-dialog>
</template>
<script>
import formDate from "@/utils/formDate";
import API from "@/API";
import AddProductClassfication from "./AddProductClassfication.vue";
import EditProductClassfication from "./EditProductClassfication.vue";
import { ElMessage, ElMessageBox } from "element-plus";
export default {
  name: "ProductClassficationList",
  emits: ["close-dialog"],
  data() {
    return {
      searchParams: {
        product_type: "",
        pageIndex: 1,
      },
      listData: [],
      totalCount: 0,
      pageCount: 0,
      isLoading: false,
      isShowAddProductClassfication: false,
      isShowEditProductClassfication: false,
      currentEditId: null,
    };
  },
  created() {
    this.getListByPage();
  },
  methods: {
    getListByPage() {
      this.isLoading = true;
      API.productClassfication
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
      ElMessageBox.confirm("确定删除该类型吗？", "提示", {
        confirmButtonText: "确定",
        cancelButtonText: "取消",
        type: "warning",
      })
        .then(() => {
          // 删除成功后重新渲染页面
          API.productClassfication.deleteById(id).then((result) => {
            ElMessage.success("删除成功");
            this.getListByPage();
          });
        })
        .catch(() => {});
    },
    editData(id) {
      this.isShowEditProductClassfication = true;
      this.currentEditId = id;
      // console.log(this.currentEditId);
    },
  },
  components: {
    AddProductClassfication,
    EditProductClassfication,
  },
};
</script>
<style></style>