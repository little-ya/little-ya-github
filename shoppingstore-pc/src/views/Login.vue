<template>
    <div class="w-full h-full flow-root">
        <img src="../assets//img/pink.webp" class="fixed w-full h-full -z-10" alt="">
        <div
            class="w-[400px] h-[280px] mx-auto my-[200px] bg-pink flex shadow shadow-white">
            <div class="flex-1">
                <div class="flex flex-row justify-center items-center py-[30px]">
                    <el-icon size="28px" class="mr-[5px] is-loading">
                        <Loading />
                    </el-icon>
                    <h2 class="text-[24px]">欢迎社区电商APP后台</h2>
                </div>
                <el-form class="box-border px-[20px]" ref="form" :model="formData" :rule="formRules">
                    <el-form-item props="account">
                        <el-input placeholder="请输入账号" v-model="formData.account"></el-input>
                    </el-form-item>
                    <el-form-item props="password">
                        <el-input :show-password="true" placeholder="请输入密码" v-model="formData.password"></el-input>
                    </el-form-item>
                    <el-form-item>
                        <el-button @click="submitForm" :loading="isSubmitForm" type="primary"
                            class="w-full">登录系统</el-button>
                    </el-form-item>
                </el-form>
            </div>
        </div>
    </div>
</template>
<script>
import { ElMessage, ElNotification } from 'element-plus';
import API from '@/API';
import { mapActions } from 'vuex';
import buildRouter from '@/utils/buildRouter';
export default {
    name: "Login",
    data() {
        return {
            formData: {
                account: "zhang",
                password: "123456",
            },
            formRules: {
                account: [
                    { required: true, message: "请输入账号", trigger: "blur" },
                ],
                password: [
                    { required: true, message: "请输入密码", trigger: "blur" },
                ]
            },
            isSubmitForm: false
        }
    },
    methods: {
        ...mapActions(["setUserInfo"]),
        // 验证表单
        submitForm() {
            this.$refs.form.validate(valid => {
                if (valid) {
                    this.checkLogin();
                }
                else {
                    ElMessage.error("请检测账号和密码是否正确")
                }
            })
            this.$router.replace({
                name: "manager"
            })
        },
        checkLogin() {
            this.isSubmitForm = true;
            API.userInfo.checkLogin(this.formData)
                .then(result => {
                    // console.log(result.data);
                    this.setUserInfo(result.data);
                    ElNotification.success({
                        title: "登录成功",
                        message: "欢迎回来",
                        type: "success"
                    });
                    let pagePermissionList = result.data.permissionList.map(item => item.children).flat(Infinity);
                    this.$router.replace({
                        name: "manager"
                    })
                    //动态添加路由
                    buildRouter(pagePermissionList);

                }).catch(error => {
                    ElMessage.error(error.msg);
                }).finally(() => {
                    this.isSubmitForm = false;
                })
        }
    }
}
</script>
<style scoped></style>