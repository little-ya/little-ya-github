<!--
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2023-11-18 20:11:34
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2025-01-17 15:27:24
 * @FilePath: \shoppingstore-pc\src\views\productInfo\ProductInfoList.vue
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
-->
<template>
  <el-card header="商品详情列表">
    <el-form inline>
      <el-form-item label="商品名称">
        <el-input
          placeholder="请输入商品名称"
          v-model="searchParams.product_name"
        ></el-input>
      </el-form-item>
      <el-form-item label="商品价格">
        <el-input
          placeholder="请输入商品最高价"
          v-model="searchParams.product_price"
        ></el-input>
      </el-form-item>
      <el-form-item label="商品类型">
        <el-input
          placeholder="请输入商品类型"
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
          v-permission-check="'productInfo:add'"
          type="success"
          icon="plus"
          @click="handleAdd"
          >新增商品</el-button
        >
      </el-form-item>
    </el-form>
    <div v-loading="isLoading" element-loading-text="正在加载中...">
      <!-- 显示表格 -->
      <el-table border stripe :data="listData" height="600">
        <el-table-column
          label="ID"
          prop="id"
          width="50"
          align="center"
        ></el-table-column>
        <el-table-column label="商品名称" prop="product_name"></el-table-column>
        <el-table-column label="商品规格" prop="product_size"></el-table-column>
        <el-table-column
          label="商品价格"
          prop="product_price"
        ></el-table-column>
        <el-table-column
          label="商品详情"
          prop="product_detail"
        ></el-table-column>
        <el-table-column label="商品类型" prop="product_type"></el-table-column>
        <el-table-column label="创建时间" width="180" align="center">
          <template #default="{ row }">
            {{ formDate(row.create_at) }}
          </template>
        </el-table-column>
        <el-table-column label="修改时间" width="180" align="center">
          <template #default="{ row }">
            {{ formDate(row.update_at) }}
          </template>
        </el-table-column>
        <el-table-column label="操作" width="180" align="center" fixed="right">
          <template #default="{ row }">
            <el-button
              type="primary"
              size="small"
              icon="edit"
              @click="editData(row.id)"
              v-permission-check="'productInfo:update'"
              >编辑</el-button
            >
            <el-button
              type="danger"
              size="small"
              icon="delete"
              @click="deleteData(row.id)"
              v-permission-check="'productInfo:deleteById'"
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
  <!-- 新增，编辑弹框 -->
  <el-dialog
    v-model="isShowEditProductInfo"
    :close-on-click-modal="false"
    :close-on-press-escape="false"
    :destroy-on-close="true"
  >
    <template #header>
      <h2 class="text-[20px]">
        {{ `${this.currentEditId ? "编辑" : "新增"}商品信息` }}
      </h2>
    </template>
    <edit-product-info
      :current-edit-id="currentEditId"
      @close-dialog="isShowEditProductInfo = false"
      @refresh="getListByPage"
    ></edit-product-info>
  </el-dialog>
</template>
<script>
import formDate from "@/utils/formDate";
import API from "@/API";
import EditProductInfo from "./EditProductInfo.vue";
import { ElMessage, ElMessageBox } from "element-plus";
export default {
  name: "ProductInfoList",
  components: {
    EditProductInfo,
  },
  data() {
    return {
      searchParams: {
        product_name: "",
        product_type: "",
        product_price: "",
        pageIndex: 1,
      },
      listData: [],
      totalCount: 0,
      pageCount: 0,
      isLoading: false,
      isShowEditProductInfo: false,
      currentEditId: "",
    };
  },
  created() {
    this.getListByPage();
  },
  methods: {
    async getListByPage() {
      this.isLoading = true;
      try {
        const { data } = await API.productInfo.getListByPage(this.searchParams);
        this.totalCount = data.totalCount;
        this.pageCount = data.pageCount;
        this.listData = data.listData;
        this.photoList = this.listData.photoList;
      } catch (error) {
        console.log(error);
      } finally {
        this.isLoading = false;
      }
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
      ElMessageBox.confirm("确定删除该商品吗？", "提示", {
        confirmButtonText: "确定",
        cancelButtonText: "取消",
        type: "warning",
      })
        .then(() => {
          // 删除成功后重新渲染页面
          API.productInfo.deleteById(id).then((result) => {
            ElMessage.success("删除成功");
            this.getListByPage();
          });
        })
        .catch(() => {});
    },
    handleAdd() {
      this.currentEditId = "";
      this.isShowEditProductInfo = true;
    },
    editData(id) {
      this.isShowEditProductInfo = true;
      this.currentEditId = id;
    },
  },
};
</script>
<style scoped lang="scss"></style>
