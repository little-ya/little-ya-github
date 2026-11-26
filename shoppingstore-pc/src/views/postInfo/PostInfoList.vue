<template>
    <el-card header="帖子列表">
        <el-form inline>
            <el-form-item label="开始时间">
                <el-date-picker
                    v-model="searchParams.startTime"
                    type="dataTime"
                    placeholder="请选择开始时间">
                </el-date-picker>
            </el-form-item>
            <el-form-item label="结束时间">
                <el-date-picker
                    v-model="searchParams.endTime"
                    type="dataTime"
                    placeholder="请选择结束时间">
                </el-date-picker>
            </el-form-item>
            <el-form-item>
                <el-button type="primary" icon="search" @click="searchPage" :loading="isLoading">查询</el-button>
                <el-button type="success" icon="plus"
                    @click="isShowAddUserInfo = true" v-permission-check="'postInfo:add'">新增帖子</el-button>
            </el-form-item>
        </el-form>
        <div v-loading="isLoading" element-loading-text="正在加载中...">
            <!-- 显示表格 -->
            <el-table border stripe :data="listData" height="600">
                <el-table-column label="ID" prop="id" width="50" align="center"></el-table-column>
                <el-table-column label="用户账号" prop="account" width="120"></el-table-column>
                <el-table-column label="用户昵称" prop="nick_name" width="120"></el-table-column>
                <el-table-column label="帖子内容" prop="post_content"></el-table-column>
                <el-table-column label="帖子类型" prop="category_name" width="90"></el-table-column>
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
                <el-table-column label="操作" width="180" align="center">
                    <template #default="{ row }">
                        <el-button type="danger" size="small" icon="delete" @click="deleteData(row.id)"
                            v-permission-check="'postInfo:deleteById'">删除</el-button>
                    </template>
                </el-table-column>
            </el-table>
        </div>
        <div class="flex flex-row justify-between items-center mt-[20px]">
            <p class="text-[12px]">当前第{{ searchParams.pageIndex }}页，共{{ pageCount }}页，共{{ totalCount }}条</p>
            <el-pagination background layout="prev, pager, next" :current-page="searchParams.pageIndex"
                @current-change="pageChange"
                :total="totalCount" />
        </div>
    </el-card>
</template>
<script>
import formDate from "@/utils/formDate";
import API from "@/API";
import { ElMessage, ElMessageBox } from 'element-plus'
export default {
    name: "PostInfoList",
    data() {
        return {
            searchParams: {
                startTime: "",
                endTime: "",
                pageIndex: 1,
            },
            listData: [],
            totalCount: 0,
            pageCount: 0,
            isLoading: false,
            isShowAddUserInfo: false,
            isShowEditUserInfo: false,
            currentEditId: null,
        }
    },
    created() {
        this.getListByPage();
    },
    methods: {
        getListByPage() {
            this.isLoading = true;
            API.postInfo.getListByPage(this.searchParams)
                .then(result => {
                    console.log(result);
                    this.totalCount = result.data.totalCount;
                    this.pageCount = result.data.pageCount;
                    this.listData = result.data.listData
                })
                .finally(() => {
                    this.isLoading = false
                })
        },
        formDate,
        pageChange(newpageIndex) {
            this.searchParams.pageIndex = newpageIndex;
            this.getListByPage()
        },
        searchPage() {
            this.searchParams.pageIndex = 1;
            this.getListByPage();
        },
        deleteData(id) {
            ElMessageBox.confirm('确定删除该用户吗？', '提示', {
                confirmButtonText: '确定',
                cancelButtonText: '取消',
                type: 'warning',
            }).then(() => {
                // 删除成功后重新渲染页面
                API.postInfo.deleteById(id)
                    .then(result => {
                        ElMessage.success('删除成功');
                        this.getListByPage();
                    })
            }).catch(() => { })
        }
    },
}
</script>
<style></style>