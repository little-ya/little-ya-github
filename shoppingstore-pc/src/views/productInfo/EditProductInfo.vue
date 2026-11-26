<template>
  <el-skeleton :rows="8" animated :loading="isLoading">
    <el-form
      ref="form"
      label-width="100"
      :model="formData"
      :rules="formRule"
      v-loading="isSubmitForm"
      element-loading-text="正在提交表单"
    >
      <el-form-item label="商品名称" prop="product_name">
        <el-input
          placeholder="请输入商品名称"
          v-model="formData.product_name"
        ></el-input>
      </el-form-item>
      <el-form-item label="商品规格" prop="product_size">
        <el-input
          placeholder="请输入商品规格"
          v-model="formData.product_size"
        ></el-input>
      </el-form-item>
      <el-form-item label="商品价格" prop="product_price">
        <el-input
          placeholder="请输入商品价格"
          v-model="formData.product_price"
        ></el-input>
      </el-form-item>
      <el-form-item label="商品详情" prop="product_detail">
        <el-input
          placeholder="请输入商品详情"
          v-model="formData.product_detail"
        ></el-input>
      </el-form-item>
      <el-form-item label="商品类型" prop="classfication_id">
        <el-select
          v-model="formData.classfication_id"
          placeholder="请选择商品类型"
        >
          <el-option
            v-for="item in options"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          />
        </el-select>
      </el-form-item>
      <el-form-item
        label="商品图片"
        v-loading="isUploadProductImg"
        element-loading-text="正在上传图片..."
        prop="photoList"
      >
        <el-upload
          action="#"
          v-model:file-list="fileList"
          list-type="picture-card"
          :auto-upload="false"
        >
          <el-icon>
            <Plus />
          </el-icon>

          <template #file="{ file }">
            <div>
              <img
                class="el-upload-list__item-thumbnail"
                :src="file.url"
                alt=""
              />
              <span class="el-upload-list__item-actions">
                <span
                  class="el-upload-list__item-preview"
                  @click="handlePictureCardPreview(file)"
                >
                  <el-icon><zoom-in /></el-icon>
                </span>
                <span
                  v-if="!disabled"
                  class="el-upload-list__item-delete"
                  @click="handleRemove(file)"
                >
                  <el-icon>
                    <Delete />
                  </el-icon>
                </span>
              </span>
            </div>
          </template>
        </el-upload>

        <el-dialog v-model="dialogVisible">
          <img w-full :src="dialogImageUrl" alt="Preview Image" />
        </el-dialog>
      </el-form-item>
      <el-form-item>
        <el-button type="primary" @click="saveData">保存数据</el-button>
        <el-button type="success" @click="resetForm">重置表单</el-button>
      </el-form-item>
    </el-form>
  </el-skeleton>
</template>
<script>
import API from "@/API";
import { ElMessage } from "element-plus";
export default {
  name: "EditProductInfo",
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
        product_name: "",
        product_size: "",
        product_price: "",
        product_detail: "",
        classfication_id: "",
        photoList: [],
      },
      options: [
        {
          value: "",
          label: "",
        },
      ],
      formRule: {
        product_name: [
          { required: true, message: "请输入商品名称", trigger: "blur" },
        ],
        product_size: [
          {
            required: true,
            message: "请输入商品规格",
            trigger: "blur",
          },
        ],
        product_price: [
          {
            required: true,
            message: "请输入商品价格",
            trigger: "blur",
          },
        ],
        product_detail: [
          {
            required: true,
            message: "请输入商品详情",
            trigger: "blur",
          },
        ],
        classfication_id: [
          {
            required: true,
            message: "请选择商品类型",
            trigger: "blur",
          },
        ],
        photoList: [
          {
            required: true,
            validator: this.validateImg,
            trigger: "blur",
          },
        ],
      },
      fileList: [],
      dialogImageUrl: "",
      dialogVisible: false,
      disabled: false,
      isUploadProductImg: false,
      isSubmitForm: false,
      isLoading: false,
    };
  },
  created() {
    if (this.currentEditId) {
      this.getDetail();
    }
    this.getAllClassficationList();
  },
  watch: {
    fileList(v) {},
  },
  methods: {
    async getDetail() {
      this.isLoading = true;
      try {
        const { data } = await API.productInfo.findProductById(
          this.currentEditId
        );
        // 删除无用属性
        ["is_del", "create_at", "update_at", "id"].forEach((key) => {
          delete data[key];
        });
        this.formData = data;
      } catch (error) {
        console.log(error);
      } finally {
        this.isLoading = false;
      }
    },
    validateImg(rule, value, callback) {
      console.log(value);
      if (this.fileList.length == 0) {
        // 未上传文件
        callback("请上传图标");
      }
      callback(); //不要忘记写这个callback
    },
    getAllClassficationList() {
      API.productClassfication.getAllList().then((result) => {
        this.options = result.data.map((item) => {
          return {
            value: item.id,
            label: item.product_type,
          };
        });
      });
    },
    // 删除图片
    handleRemove(file) {
      const i = this.fileList.findIndex((item) => item.url === file.url);
      this.fileList.splice(i, 1);
    },
    // 预览图片
    handlePictureCardPreview(file) {
      this.dialogImageUrl = file.url;
      this.dialogVisible = true;
    },
    saveData() {
      // 获取表单dom元素，验证表单
      this.$refs.form.validate((valid) => {
        if (valid) {
          // 验证成功
          this.editProductInfo();
          this.$emit("refresh");
        } else {
        }
      });
    },
    editProductInfo() {
      this.isSubmitForm = true;
      const formData = new FormData();
      //构键数据
      for (let i in this.formData) {
        if (this.formData?.photoList) delete this.formData.photoList;
        formData.append(i, this.formData[i]);
      }

      //构键图片
      for (let item of this.fileList) {
        formData.append("product_img", item.raw);
      }
      let apiName = "addProductAndImage";
      if (this.currentEditId) {
        formData.set("id", this.currentEditId);
        apiName = "updateProductInfo";
      }
      //调用接口
      API.productInfo[apiName](formData)
        .then((result) => {
          ElMessage.success(`${this.currentEditId ? "编辑" : "新增"}成功`);
          this.$emit("close-dialog");
        })
        .finally(() => {
          this.isSubmitForm = false;
        });
    },
    // 重置表单
    resetForm() {
      this.$refs.form.resetFields();
    },
  },
};
</script>
<style></style>
