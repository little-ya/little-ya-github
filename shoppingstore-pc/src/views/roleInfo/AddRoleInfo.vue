<!--
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2024-01-21 10:35:57
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2024-01-23 14:59:01
 * @FilePath: \shoppingstore-pc\src\views\roleInfo\AddRoleInfo.vue
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
-->
<template>
  <el-form
    label-width="100"
    :model="formData"
    :rules="formRule"
    ref="form"
    v-loading="isSubmitForm"
    element-loading-text="正在提交表单"
  >
    <el-form-item label="角色名称" prop="role_name">
      <el-input
        placeholder="请输入角色名称"
        v-model="formData.role_name"
      ></el-input>
    </el-form-item>
    <el-form-item>
      <el-button type="primary" @click="saveData">保存数据</el-button>
      <el-button type="success" @click="resetForm">重置表单</el-button>
    </el-form-item>
  </el-form>
</template>
<script>
import API from "@/API";
import { ElMessage } from "element-plus";
export default {
  name: "AddUserInfo",
  emits: ["close-dialog", "refresh"],
  data() {
    return {
      formData: {
        role_name: "",
      },
      formRule: {
        role_name: [
          {
            required: true,
            message: "请输入角色名称",
            trigger: "blur",
          },
        ],
      },
      isSubmitForm: false,
    };
  },
  methods: {
    saveData() {
      // 获取表单dom元素，验证表单
      this.$refs.form.validate((valid) => {
        if (valid) {
          // 验证成功
          this.addRoleInfo();
          this.$emit("refresh")
        } else {
        }
      });
    },
    // 上传数据
    addRoleInfo() {
      this.isSubmitForm = true;
      API.roleInfo
        .add(this.formData)
        .then((result) => {
          ElMessage.success("添加成功");
          // 新增成功之后 关闭模态框
          this.$emit("close-dialog");
        })
        .finally(() => {
          this.isSubmitForm = false;
        });
    },
    // 重置表单
    resetForm() {
      this.$refs.form.resetFiedls();
    },
  },
};
</script>
<style></style>