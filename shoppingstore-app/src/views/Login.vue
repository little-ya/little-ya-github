<!--
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2024-01-21 10:35:45
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2024-02-29 13:05:53
 * @FilePath: \shoppingstore-app\src\views\Login.vue
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
-->
<template>
  <page-view>
    <div class="flex flex-col h-full px-[20px] box-border">
      <div class="flex justify-between items-center p-[10px]">
        <Icon
          size="20"
          class="backBtn"
          @click="router.back()"
          name="arrow-left"
        />
        <div class="text-gray-400">帮助</div>
      </div>
      <div>
        <h2 class="ml-[20px] text-center">密码登录</h2>
        <Form ref="loginForm">
          <Cell-group inset>
            <Field
              v-model="formData.account"
              name="账号"
              label="账号"
              placeholder="请输入账号"
              :rules="[{ required: true, message: '请填写账号' }]"
            />
            <div class="flex flex-row items-center">
              <Field
                v-model="formData.password"
                type="password"
                name="密码"
                label="密码"
                placeholder="请输入密码"
                :rules="[{ required: true, message: '请填写密码' }]"
              />
            </div>
            <div class="flex justify-between">
              <a href="javascript:void(0)" class="text-[#8d9aaa] text-[12px]"
                >验证码登录</a
              >
              <a href="javascript:viod(0)" class="text-[#8d9aaa] text-[12px]"
                >忘记密码？</a
              >
            </div>
          </Cell-group>
        </Form>
      </div>
      <div class="mt-[15px] text-center">
        <Button
          @click="checkLogin"
          class="bg-primaryColor rounded-[25px] px-[20px] box-border text-[white] w-full"
          :disabled="!isAgree"
        >
          登录
        </Button>
        <div class="text-[12px] flex flex-row justify-center mt-[8px]">
          <Checkbox
            icon-size="16"
            v-model="isAgree"
            class="flex items-start w-full"
          >
            <span class="text-[#cacaca]"> 已阅读并同意</span>
            <a href="javascript:void(0)" class="text-black text-[12px]"
              >《用户协议》</a
            >
            <a href="javascript:void(0)" class="text-black text-[12px]"
              >《隐私政策》</a
            >
            <a href="javascript:void(0)" class="text-black text-[12px]"
              >《儿童/青少年个人信息保护规则》</a
            >
          </Checkbox>
        </div>
      </div>
      <div class="mt-[40px] flex justify-evenly items-center text-[40px]">
        <span class="iconfont icon-weixin text-[38px]"></span>
        <span class="iconfont icon-qq text-[38px]"></span>
        <span class="iconfont icon-iphone text-[38px]"></span>
        <span class="iconfont icon-weibo text-[38px]"></span>
      </div>
    </div>
  </page-view>
</template>
<script setup>
import API from "@/API";
import {
  Icon,
  Form,
  Field,
  CellGroup,
  Button,
  Checkbox,
  showNotify,
  showToast,
} from "vant";
import { ref, reactive } from "vue";
import { useRouter } from "vue-router";
const router = useRouter();
import userInfoStore from "@/store/userInfoStore";
const _userInfoStore = userInfoStore();
const formData = reactive({
  account: "zhang",
  password: "123456",
});
const isAgree = ref(false);
const loginForm = ref(null);
const checkLogin = () => {
  loginForm.value
    .validate()
    .then(() => {
      API.userInfo.userCheckLogin(formData).then((result) => {
        showToast({ type: "success", message: "登录成功" });
        // 登录信息全局控制
        _userInfoStore.setUserInfo(result.data);
        router.replace({
          name: "my",
        });
      });
    })
    .catch((error) => {
      showNotify({ type: "warning", message: "表单验证失败" });
    });
};
</script>
<style scoped lang="scss"></style>
