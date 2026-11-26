<template>
    <div v-loading="isLoading"
        element-loading-text="正在加载...">
        <el-checkbox-group v-model="selectedRoleIds">
            <el-checkbox v-for="(item) in allRoles" :key="item.id" :label="item.id">{{ item.role_name }}</el-checkbox>
        </el-checkbox-group>
        <el-form-item class="mt-[20px]">
            <el-button type="primary" @click="saveData" :loading="isSubmitForm">保存数据</el-button>
            <el-button type="warning" @click="$emit('close-dialog')">关闭</el-button>
        </el-form-item>
    </div>
</template>
<script>
import API from '@/API';
import { ElMessage } from 'element-plus';
export default {
    name: "AuthRole",
    emits: ["close-dialog"],
    props: {
        userId: {
            type: Number,
            required: true
        }
    },
    data() {
        return {
            allRoles: [],
            selectedRoleIds: [],
            isLoading: true,
            isSubmitForm: false,
        }
    },
    created() {
        console.log(this.userId);
        // this.getAllRoleList()
        // this.getUserRoleByUserId(this.userId);
        this.initData();
    },
    methods: {
        getAllRoleList() {
            return API.roleInfo.getAllList()
                .then(result => {
                    this.allRoles = result.data
                    return Promise.resolve()
                })
        },
        getUserRoleByUserId(user_id) {
            return API.userRoleInfo.getUserRoleByUserId(user_id)
                .then(result => {
                    this.selectedRoleIds = result.data.map(item => item.role_id)
                    return Promise.resolve()
                })
        },

        // 数据同时加载完才行
        initData() {
            Promise.all([this.getAllRoleList(), this.getUserRoleByUserId(this.userId)])
                .finally(() => {
                    this.isLoading = false;
                })
        },
        // 保存数据
        saveData() {
            this.isSubmitForm = true;
            API.userRoleInfo.saveRoleData(this.userId, this.selectedRoleIds)
                .then(result => {
                    ElMessage.success("保存成功");
                    this.$emit('close-dialog')
                }).finally(() => {
                    this.isSubmitForm = false;
                })
        }
    }
}
</script>
<style scoped></style>