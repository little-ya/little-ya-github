<!--
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2024-01-21 10:35:57
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2024-02-07 14:15:20
 * @FilePath: \shoppingstore-pc\src\views\productClassfication\AddProductClassfication.vue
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
    <el-form-item label="分类名称" prop="product_type">
      <el-input
        placeholder="请输入商品分类名称"
        v-model="formData.product_type"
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
  name: "AddProductClassfication",
  emits: ["close-dialog","refresh"],
  data() {
    return {
      formData: {
        product_type: "",
      },
      formRule: {
        product_type: [
          {
            required: true,
            message: "请输入商品分类名称",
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
          this.addClassficationInfo();
          this.$emit("refresh");
        } else {
        }
      });
    },
    // 上传数据
    addClassficationInfo() {
      this.isSubmitForm = true;
      API.productClassfication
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