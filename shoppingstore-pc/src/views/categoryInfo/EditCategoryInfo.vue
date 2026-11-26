<template>
    <el-skeleton :rows="8" animated :loading="isLoading">
        <el-form label-width="100" :model="formData" :rules="formRule" ref="form" v-loading="isSubmitForm"
            element-loading-text="正在提交表单">
            <el-form-item label="分类名称" prop="category_name">
                <el-input placeholder="请输入分类名称" v-model="formData.category_name"></el-input>
            </el-form-item>
            <el-form-item>
                <el-button type="primary" @click="saveData">保存数据</el-button>
                <el-button type="warning" @click="resetForm">重置表单</el-button>
            </el-form-item>
        </el-form>
    </el-skeleton>
</template>
<script>
import API from "@/API";
import { ElMessage } from "element-plus";

export default {
    name: "EditCategoryInfo",
    emits: ["close-dialog"],
    props: {
        currentEditId: {
            type: Number,
            required: true
        }
    },
    data() {
        return {
            formData: {
                id: "",
                category_name: "",
            },
            formRule: {
                category_name: [
                    {
                        required: true, message: '请输入分类名称', trigger: 'blur',
                    },
                ],
            },
            isSubmitForm: false,
            isLoading: true
        }
    },
    methods: {
        saveData() {
            // 获取表单dom元素，验证表单
            this.$refs.form.validate(valid => {
                if (valid) {
                    // 验证成功
                    this.editCategoryInfo();
                }
                else {

                }
            })
        },
        // 上传数据
        editCategoryInfo() {
            this.isSubmitForm = true;
            API.categoryInfo.update(this.formData)
                .then(result => {
                    ElMessage.success('修改成功');
                    // 新增成功之后 关闭模态框
                    this.$emit("close-dialog")
                }).finally(() => {
                    this.isSubmitForm = false;
                })
        },
        // 重置表单
        resetForm() {
            this.$refs.form.resetFiedls();
        }
    },
    created() {
        API.categoryInfo.findById(this.currentEditId)
            .then(result => {
                this.formData = result.data;
                this.isLoading = false;
            })
    },
}
</script>
<style></style>