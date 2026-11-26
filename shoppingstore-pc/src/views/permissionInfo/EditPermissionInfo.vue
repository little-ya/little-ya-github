<template>
  <el-form
    :model="formData"
    label-width="120"
    :rules="formRules"
    ref="form"
    v-loading="isLoading"
    element-loading-text="正在加载数据..."
  >
    <el-form-item label="上级菜单" prop="parent_id">
      <el-tree-select
        v-model="formData.parent_id"
        :data="permissionTreeData"
        check-strictly
        :render-after-expand="false"
      />
    </el-form-item>
    <el-form-item label="菜单类型" prop="permission_type">
      <el-radio-group v-model="formData.permission_type">
        <el-radio :label="0">目录</el-radio>
        <el-radio :label="1">页面</el-radio>
        <el-radio :label="2">按钮</el-radio>
      </el-radio-group>
    </el-form-item>
    <el-form-item label="权限名称" prop="permission_name">
      <el-input
        placeholder="请输入权限名称"
        v-model="formData.permission_name"
      ></el-input>
    </el-form-item>
    <el-form-item label="权限标识" prop="permission_key">
      <el-input
        placeholder="请输入权限标识"
        v-model="formData.permission_key"
      ></el-input>
    </el-form-item>
    <el-form-item
      label="图标"
      prop="icon"
      v-if="this.formData.permission_type == 0"
    >
      <el-input placeholder="请输入图标" v-model="formData.icon"></el-input>
    </el-form-item>
    <el-form-item
      label="页面路由"
      prop="route_path"
      v-if="this.formData.permission_type == 1"
    >
      <el-input
        placeholder="请输入页面路由"
        v-model="formData.route_path"
      ></el-input>
    </el-form-item>
    <el-form-item
      label="组件路径"
      prop="component_path"
      v-if="this.formData.permission_type == 1"
    >
      <el-input
        placeholder="请输入组件路径"
        v-model="formData.component_path"
      ></el-input>
    </el-form-item>
    <el-form-item label="排序" prop="sort">
      <el-input-number v-model="formData.sort"></el-input-number>
    </el-form-item>
    <el-form-item label="权限说明">
      <el-input
        type="textarea"
        placeholder="请输入权限说明"
        v-model="formData.marks"
      ></el-input>
    </el-form-item>
    <el-form-item>
      <el-button type="primary" @click="submitForm" :loading="isSubmit"
        >保存数据</el-button
      >
      <el-button type="warning">重置表单</el-button>
    </el-form-item>
  </el-form>
</template>
<script>
import API from "@/API";
import { ElMessage } from "element-plus";

export default {
  name: "EditPermissionInfo",
  emits: ["close-dialog", "refresh"],
  props: {
    currentEditId: {
      type: [Number, String],
      required: true,
    },
  },
  data() {
    return {
      formData: {
        parent_id: 0,
        permission_type: 0,
        icon: "",
        permission_name: "",
        permission_key: "",
        route_path: "",
        component_path: "",
        sort: 0,
        marks: "",
      },
      isSubmit: false,
      isLoading: false,
      permissionTreeData: [
        {
          label: "全局",
          value: 0,
          children: [],
        },
      ],
    };
  },
  computed: {
    formRules() {
      return {
        parent_id: [
          { required: true, message: "请选择上级菜单", trigger: "blur" },
        ],
        permission_type: [
          { required: true, message: "请选择菜单类型", trigger: "blur" },
        ],
        permission_name: [
          { required: true, message: "请输入权限名称", trigger: "blur" },
        ],
        permission_key: [
          { required: true, message: "请输入权限标识", trigger: "blur" },
        ],
        sort: [{ required: true, message: "请输入排序", trigger: "blur" }],
        icon: [
          {
            required: this.formData.permission_type == 0,
            message: "请输入图标",
            trigger: "blur",
          },
        ],
        route_path: [
          {
            required: this.formData.permission_type == 1,
            message: "请输入页面路由",
            trigger: "blur",
          },
        ],
        component_path: [
          {
            required: this.formData.permission_type == 1,
            message: "请输入组件路径",
            trigger: "blur",
          },
        ],
      };
    },
  },
  created() {
    if (this.currentEditId) {
      this.getDetail(this.currentEditId);
    }
    this.getPermissionTreeData();
  },
  methods: {
    getPermissionTreeData() {
      API.permissionInfo.getPermissionTreeData().then((result) => {
        this.permissionTreeData[0].children = result.data;
      });
    },
    getDetail(id) {
      this.isLoading = true;
      API.permissionInfo
        .findById(id)
        .then((result) => {
          this.formData = result.data;
        })
        .finally(() => {
          this.isLoading = false;
        });
    },
    submitForm() {
      this.$refs.form.validate((valid) => {
        if (valid) {
          this.saveData();
          this.$emit("refresh");
        } else {
          ElMessage.error("请将表单填写完整");
        }
      });
    },
    saveData() {
      this.isSubmit = true;
      const apiName = this.currentEditId ? "update" : "add";
      API.permissionInfo[apiName](this.formData)
        .then((result) => {
          console.log(result);
          ElMessage.success("保存成功");
          this.$emit("close-dialog");
        })
        .finally(() => {
          this.isSubmit = false;
        });
    },
  },
};
</script>
<style></style>
