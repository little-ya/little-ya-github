<!--
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2023-11-20 11:38:56
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2024-01-19 17:54:01
 * @FilePath: \shoppingstore-pc\src\views\productInfo\PhotoInfoList.vue
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
-->
<template>
  <el-card header="商品图片列表">
    <photo-item
      v-for="item in listData"
      :key="item.id"
      :item="item"
    ></photo-item>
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
import photoItem from "@/components/photo-item.vue";
import API from "@/API";
import { ElMessage, ElMessageBox } from "element-plus";
export default {
  name: "PhotoInfoList",
  data() {
    return {
      searchParams: {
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
    this.getAllListForPage();
  },
  methods: {
    async getAllListForPage() {
      this.isLoading = true;
      try {
        const { data } = await API.productInfo.getAllListForPage(
          this.searchParams.pageIndex
        );
        this.totalCount = data.totalCount;
        this.pageCount = data.pageCount;
        this.listData = data.listData;
      } catch (error) {
        console.log(error);
      } finally {
        this.isLoading = false;
      }
    },
    formDate,
    pageChange(newpageIndex) {
      this.searchParams.pageIndex = newpageIndex;
      this.getAllListForPage();
    },
    searchPage() {
      this.searchParams.pageIndex = 1;
      this.getAllListForPage();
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
            this.getAllListForPage();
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
