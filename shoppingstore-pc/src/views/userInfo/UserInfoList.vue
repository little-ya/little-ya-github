<template>
    <el-card header="用户信息">
        <el-form inline>
            <el-form-item label="账号">
                <el-input placeholder="请输入账号查询" v-model="searchParams.account"></el-input>
            </el-form-item>
            <el-form-item label="手机号">
                <el-input placeholder="请输入手机号查询" v-model="searchParams.telephone"></el-input>
            </el-form-item>
            <el-form-item>
                <el-button type="primary" icon="search" @click="searchPage" :loading="isLoading">查询</el-button>
                <el-button type="success" icon="plus" @click="isShowAddUserInfo = true"
                    v-permission-check="'userInfo:add'">新增用户</el-button>
            </el-form-item>
        </el-form>
        <div v-loading="isLoading" element-loading-text="正在加载中...">
            <!-- 显示表格 -->
            <el-table border stripe :data="listData" height="600">
                <el-table-column label="ID" prop="id" width="50" align="center"></el-table-column>
                <el-table-column label="账号" prop="account" width="90"></el-table-column>
                <el-table-column label="昵称" prop="nick_name" width="90"></el-table-column>
                <el-table-column label="头像" width="90" align="center">
                    <template #default="{ row }">
                        <el-image :preview-teleported="true" :src="baseURL + row.avatar"
                            :preview-src-list="[baseURL + row.avatar]"
                            class="w-[60px] h-[60px]"></el-image>
                    </template>
                </el-table-column>
                <el-table-column label="手机号" prop="telephone" align="center"></el-table-column>
                <el-table-column label="邮箱" prop="email"></el-table-column>
                <el-table-column label="角色" align="center" width="120">
                    <template #default="{ row }">
                        <el-tag v-for="(item, index) in row.roles" :key="index">{{ item.role_name }}</el-tag>
                    </template>
                </el-table-column>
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
                        <el-button type="primary" size="small" icon="edit" @click="editData(row.id)"
                            v-permission-check="'userInfo:update'">编辑</el-button>
                        <el-button type="danger" size="small" icon="delete" @click="deleteData(row.id)"
                            v-permission-check="'userInfo:deleteById'">删除</el-button>
                        <el-button type="success" size="small" icon="stamp" @click="startAuthRole(row.id)"
                            v-permission-check="'userRoleInfo:saveRoleData'">分配角色</el-button>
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
    <!-- 新增弹出的模态框 -->
    <el-dialog v-model="isShowAddUserInfo"
        :close-on-click-modal="false"
        :close-on-press-escape="false"
        :destroy-on-close="true">
        <template #header>
            <h2 class="text-[20px]">新增用户信息</h2>
        </template>
        <add-user-info @close-dialog="isShowAddUserInfo = false"></add-user-info>
    </el-dialog>
    <el-dialog v-model="isShowEditUserInfo"
        :close-on-click-modal="false"
        :close-on-press-escape="false"
        :destroy-on-close="true">
        <template #header>
            <h2 class="text-[20px]">编辑用户信息</h2>
        </template>
        <edit-user-info :current-edit-id="currentEditId" @close-dialog="isShowEditUserInfo = false"></edit-user-info>
    </el-dialog>
    <el-dialog v-model="isShowAuthRoleInfo"
        :close-on-click-modal="false"
        :close-on-press-escape="false"
        :destroy-on-close="true">
        <template #header>
            <h2 class="text-[20px]">分配角色</h2>
        </template>
        <auth-role :user-id="currentUserAuthId" @close-dialog="isShowAuthRoleInfo = false"></auth-role>
    </el-dialog>
</template>
<script>
import formDate from "@/utils/formDate";
import API from "@/API";
import AddUserInfo from "./AddUserInfo.vue";
import EditUserInfo from "./EditUserInfo.vue";
import AuthRole from "./AuthRole.vue";
import { ElMessage, ElMessageBox } from 'element-plus'
export default {

    name: "UserInfoList",
    data() {
        return {
            searchParams: {
                account: "",
                telephone: "",
                pageIndex: 1,
            },
            listData: [],
            totalCount: 0,
            pageCount: 0,
            isLoading: false,
            isShowAddUserInfo: false,
            isShowEditUserInfo: false,
            isShowAuthRoleInfo: false,
            currentEditId: null,
            currentUserAuthId: null,
        }
    },
    created() {
        this.getListByPage();
    },
    methods: {
        getListByPage() {
            this.isLoading = true;
            API.userInfo.getListByPage(this.searchParams)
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
                API.userInfo.deleteById(id)
                    .then(result => {
                        ElMessage.success('删除成功');
                        this.getListByPage();
                    })
            }).catch(() => { })
        },
        editData(id) {
            this.isShowEditUserInfo = true;
            this.currentEditId = id;
        },
        startAuthRole(id) {
            this.isShowAuthRoleInfo = true;
            this.currentUserAuthId = id;
        }
    },
    components: {
        AddUserInfo,
        EditUserInfo,
        AuthRole,
    }
}
</script>
<style></style>