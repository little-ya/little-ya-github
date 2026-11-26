<template>
  <el-card header="订单列表">
    <el-form inline>
      <el-form-item label="订单号">
        <el-input
          placeholder="请输入订单号"
          v-model="searchParams.id"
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
        <el-table-column label="用户" prop="account"></el-table-column>
        <el-table-column label="订单号" prop="order_id"></el-table-column>
        <el-table-column label="商品名称" prop="product_name"></el-table-column>
        <el-table-column
          label="商品数量"
          prop="product_count"
        ></el-table-column>
        <el-table-column
          label="收货人电话"
          prop="receiver_phone"
        ></el-table-column>
        <el-table-column label="收货人地址" prop="address"></el-table-column>
        <el-table-column
          label="订单总价"
          prop="order_total_amount"
        ></el-table-column>
        <el-table-column label="订单状态" prop="order_status">
          <template #default="{ row }">
            <span v-if="row.order_status === '0'">待付款</span>
            <span v-if="row.order_status === '1'">待发货</span>
            <span v-if="row.order_status === '2'">发货</span>
            <span v-if="row.order_status === '3'">退货</span>
          </template>
        </el-table-column>
        <el-table-column label="创建时间" width="180" align="center">
          <template #default="{ row }">
            {{ formDate(row.create_at) }}
          </template>
        </el-table-column>
        <el-table-column label="操作" width="180" align="center" fixed="right">
          <template #default="{ row }">
            <el-button
              type="danger"
              size="small"
              icon="delete"
              @click="deleteData(row.id)"
              v-permission-check="'orderInfo:deleteById'"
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
  name: "OrderInfoList",
  data() {
    return {
      searchParams: {
        id: "",
        pageIndex: 1,
      },
      listData: [],
      totalCount: 0,
      pageCount: 0,
      isLoading: false,
      isShowAddProductInfo: false,
      currentEditId: null,
    };
  },
  created() {
    this.getListByPage();
  },
  methods: {
    getListByPage() {
      this.isLoading = true;
      API.orderInfo
        .getListByPage(this.searchParams)
        .then((result) => {
          this.totalCount = result.data.totalCount;
          this.pageCount = result.data.pageCount;
          result.data.listData.forEach((item) => {
            item.address = item.province + item.city + item.area;
          });
          this.listData = result.data.listData;
        })
        .catch((err) => console.log(err))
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
      ElMessageBox.confirm("确定删除该订单吗？", "提示", {
        confirmButtonText: "确定",
        cancelButtonText: "取消",
        type: "warning",
      })
        .then(() => {
          // 删除成功后重新渲染页面
          API.orderInfo.deleteById(id).then((result) => {
            ElMessage.success("删除成功");
            this.getListByPage();
          });
        })
        .catch(() => {});
    },
  },
};
</script>
<style></style>
