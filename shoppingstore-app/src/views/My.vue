<template>
  <page-view>
    <img class="bg-img" src="../assets/img/bgImg.png" alt="" />
    <div class="h-[45px] flex items-center justify-between px-[10px]">
      <span class="iconfont icon-caidan text-[18px]"></span>
      <div class="flex items-center">
        <div
          class="bg-gray-400 flex items-center px-[5px] py-[3px] box-border rounded-[25px]"
        >
          <span class="iconfont icon-tupian"></span>
          <span class="text-[12px] text-white ml-[5px]">设置背景</span>
        </div>
        <span class="iconfont icon-saoyisao text-[18px] ml-[10px]"></span>
        <span class="iconfont icon-fenxiang_2 text-[18px] ml-[10px]"></span>
      </div>
    </div>
    <div class="px-[10px]">
      <div class="flex items-center">
        <div
          class="w-[50px] h-[50px] rounded-[50%] border-1 border-solid border-white"
          @click="isShowPicker = true"
        >
          <img
            class="w-full h-full rounded-[50%]"
            :src="BASE_URL + _userInfoStore.avatar"
            alt=""
          />
        </div>
        <div class="felx-1 overflow-auto ml-[15px] flex flex-col text-white">
          <span>{{ _userInfoStore.nick_name }}</span>
          <span class="text-[12px] mt-[10px]"
            >shoppingID:
            <span>33672920</span>
            <span class="iconfont icon-erweima text-[12px] ml-[3px]"></span>
          </span>
        </div>
      </div>
      <div class="mt-[10px] text-[12px] text-white">点击这里，填写简介</div>
      <div
        class="bg-gray-400 flex justify-center py-[3px] px-[8px] text-pink mt-[10px] w-[26px] box-border rounded-[25px]"
      >
        <span
          class="iconfont text-[12px] icon-nvsheng"
          style="color: pink"
        ></span>
      </div>
      <div class="flex items-center justify-between mt-[15px]">
        <div class="flex">
          <div
            class="flex flex-col text-[12px] justify-center items-center text-[white]"
          >
            <span>2</span>
            <span>关注</span>
          </div>
          <div
            class="flex flex-col text-[12px] justify-center items-center text-[white] ml-[12px]"
          >
            <span>2</span>
            <span>粉丝</span>
          </div>
          <div
            class="flex flex-col text-[12px] justify-center items-center text-[white] ml-[12px]"
          >
            <span>0</span>
            <span>获赞及收藏</span>
          </div>
        </div>
        <div class="flex items-center">
          <div
            class="bg-gray-400 flex justify-center items-center py-[3px] px-[10px] box-border border-1 border-white border-solid rounded-[25px]"
          >
            <span class="text-[12px] text-white ml-[5px]">编辑资料</span>
          </div>
          <div
            class="bg-gray-400 border-1 border-white border-solid ml-[10px] flex items-center justify-center py-[3px] px-[8px] box-border rounded-[25px]"
          >
            <span
              class="text-[16px] text-white ml-[5px] iconfont icon-shezhi"
            ></span>
          </div>
        </div>
      </div>
    </div>
    <Popup
      v-model:show="isShowPicker"
      round
      position="bottom"
      style="height: 8%"
    >
      <!-- <Uploader v-model="postImgList" multiple :max-count="9"></Uploader> -->
      <input
        ref="chooseFile"
        type="file"
        accept="image/"
        hidden
        @change="changeFile($event)"
      />
      <div
        class="flex justify-center items-center h-full"
        @click="updateAvater"
      >
        <span class="text-[18px] text-gray-400">点击上传头像</span>
      </div>
    </Popup>
  </page-view>
</template>

<script setup>
import userInfoStore from "@/store/userInfoStore";
import { inject, ref } from "vue";
import API from "@/API";
const _userInfoStore = userInfoStore();
import { Popup } from "vant";
const BASE_URL = inject("BASE_URL");
const isShowPicker = ref(false);
const chooseFile = ref(null);

const updateAvater = () => {
  chooseFile.value.click();
};
const changeFile = (event) => {
  console.log(event.currentTarget.files[0]);
  let file = event.currentTarget.files[0];
  const formData = new FormData();
  formData.append("avatar", file);
  API.userInfo.editUserAvater(formData).then((res) => {
    _userInfoStore.setAvatar(res.data.avatar);
    isShowPicker.value = false;
  });
};
</script>

<style lang="scss" scoped>
.bg-img {
  position: absolute;
  width: 100%;
  height: 45%;
  z-index: -99;
}

.iconfont {
  color: white;
}
</style>
