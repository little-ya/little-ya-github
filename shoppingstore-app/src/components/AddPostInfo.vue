<template>
  <page-view class="flex flex-col">
    <NavBar title="发帖子"></NavBar>
    <Skeleton :loading="isLoading" :row="4">
      <div class="felx-1 overflow-auto">
        <textarea
          v-model="post_content"
          class="w-full border-none bg-gray-100 h-[150px] resize-none box-border p-[8px]"
        ></textarea>
      </div>
      <Field
        v-model="choosedCategory.text"
        label="帖子类别"
        is-link
        placeholder="点击选择帖子类别"
        readonly
        @click="isShowPicker = true"
      >
      </Field>
      <Popup v-model:show="isShowPicker" round position="bottom">
        <Picker
          :columns="allCategoryInfoList"
          @cancel="isShowPicker = false"
          @confirm="onChooseCateogry"
        >
        </Picker>
      </Popup>
      <div class="box-border p-[8px]">
        <Uploader v-model="postImgList" multiple :max-count="9"></Uploader>
      </div>
      <Button
        :disabled="!isFormValidate"
        :loading="isLoading"
        loading-text="正在提交"
        class="bg-primaryColor text-white"
        @click="submitPostInfo"
        >发贴</Button
      >
    </Skeleton>
  </page-view>
</template>

<script setup>
import API from "@/API";
import {
  NavBar,
  Field,
  Popup,
  Picker,
  Skeleton,
  Uploader,
  Button,
  showToast,
} from "vant";
import { reactive, ref, computed, defineEmits } from "vue";

const emit = defineEmits("[close-popup]");
const post_content = ref("");
const isLoading = ref(false);
const allCategoryInfoList = ref([]);
const initData = () => {
  isLoading.value = true;
  // 帖子分类信息
  API.categoryInfo
    .getAllList()
    .then((result) => {
      console.log(result.data);
      allCategoryInfoList.value = result.data.map((item) => {
        return {
          text: item.category_name,
          value: item.id,
        };
      });
    })
    .finally(() => {
      isLoading.value = false;
    });
};
initData();
const isShowPicker = ref(false);
const choosedCategory = reactive({
  text: "",
  value: "",
});

// 选择帖子分类之后
const onChooseCateogry = ({ selectedOptions }) => {
  isShowPicker.value = false;
  choosedCategory.text = selectedOptions[0].text;
  choosedCategory.value = selectedOptions[0].value;
};

// 通过计算属性，实现表单验证
const isFormValidate = computed(() => {
  if (!post_content.value) {
    return false;
  }
  if (!choosedCategory.value) {
    return false;
  }
  return true;
});

const postImgList = ref([]);

const submitPostInfo = () => {
  isLoading.value = true;
  let formData = new FormData();
  formData.append("post_content", post_content.value);
  formData.append("category_id", choosedCategory.value);
  postImgList.value.forEach((item) => {
    formData.append("post_img", item.file);
  });
  API.postInfo.add(formData).then((result) => {
    showToast({ type: "success", message: "发帖成功" });
    emit("close-popup");
  });
};
</script>

<style></style>
