<template>
  <el-card header="商品评论列表">
    <el-form inline>
      <el-form-item label="订单">
        <el-input
          placeholder="请输入订单"
          v-model="searchParams.order_id"
        ></el-input>
      </el-form-item>
      <el-form-item label="评论">
        <el-input
          placeholder="请输入评论"
          v-model="searchParams.comment"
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
        <el-table-column label="用户" prop="account"></el-table-column>
        <el-table-column label="订单号" prop="order_id"></el-table-column>
        <el-table-column label="评论" prop="comment"></el-table-column>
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
              type="danger"
              size="small"
              icon="delete"
              @click="deleteData(row.id)"
              v-permission-check="'productComment:deleteById'"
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
</template>
<script>
import formDate from "@/utils/formDate";
import API from "@/API";
import { ElMessage, ElMessageBox } from "element-plus";
export default {
  name: "ProductCommentList",
  data() {
    return {
      searchParams: {
        order_id: "",
        comment: "",
        pageIndex: 1,
      },
      listData: [],
      totalCount: 0,
      pageCount: 0,
      isLoading: false,
      isShowAddProductInfo: false,
      isShowEditProductInfo: false,
      currentEditId: null,
    };
  },
  created() {
    this.getListByPage();
  },
  methods: {
    getListByPage() {
      this.isLoading = true;
      API.productComment
        .getListByPage(this.searchParams)
        .then((result) => {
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
      ElMessageBox.confirm("确定删除该商品评论吗？", "提示", {
        confirmButtonText: "确定",
        cancelButtonText: "取消",
        type: "warning",
      })
        .then(() => {
          //   删除成功后重新渲染页面
          API.productComment.deleteById(id).then((result) => {
            // console.log(result);
            ElMessage.success("删除成功");
            this.getListByPage();
          });
        })
        .catch(() => {});
    },
    editData(id) {
      this.isShowEditProductInfo = true;
      this.currentEditId = id;
    },
  },
};
</script>
<style></style>