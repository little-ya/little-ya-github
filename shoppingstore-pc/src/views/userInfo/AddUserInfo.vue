<template>
    <el-divider content-position="center">
        <p class="text-red-900 italic">请注意：默认添加用户角色为普通用户</p>
    </el-divider>
    <el-form label-width="100" :model="formData" :rules="formRule" ref="form" v-loading="isSubmitForm"
        element-loading-text="正在提交表单">
        <el-form-item label="账号" prop="account">
            <el-input placeholder="请输入账号" v-model="formData.account"></el-input>
        </el-form-item>
        <el-form-item label="密码" prop="password">
            <el-input placeholder="请输入密码" show-password v-model="formData.password"></el-input>
        </el-form-item>
        <el-form-item label="确认密码" prop="confirmPassword">
            <el-input placeholder="请输入确认密码" show-password v-model="formData.confirmPassword"></el-input>
        </el-form-item>
        <el-form-item label="昵称" prop="nick_name">
            <el-input placeholder="请输入昵称" v-model="formData.nick_name"></el-input>
        </el-form-item>
        <el-form-item label="手机号" prop="telephone">
            <el-input placeholder="请输入手机号" v-model="formData.telephone"></el-input>
        </el-form-item>
        <el-form-item label="邮箱" prop="email">
            <el-input placeholder="请输入邮箱" v-model="formData.email"></el-input>
        </el-form-item>
        <el-form-item label="头像" prop="avatar" v-loading="isUploadAvatar" element-loading-text="正在上传图片...">
            <div class="w-[200px] h-[200px] border border-gray-500 border-dotted">
                <vue-cropper ref="cropper"
                    :img="option.img"
                    :output-size="option.size"
                    :output-type="option.outputType"
                    :info="true"
                    :full="option.full"
                    :can-move="option.canMove"
                    :can-move-box="option.canMoveBox"
                    :fixed-box="option.fixedBox"
                    :original="option.original"
                    :auto-crop="option.autoCrop"
                    :auto-crop-width="option.autoCropWidth"
                    :auto-crop-height="option.autoCropHeight"
                    :center-box="option.centerBox"
                    :high="option.high"
                    mode="contain"
                    :max-img-size="option.max"></vue-cropper>
            </div>
            <div class="flex flex-col items-center justify-evenly ml-[20px]">
                <input type="file" accept="image/" hidden @change="changeFile($event)" ref="chooseFile">
                <el-button type="primary" @click="$refs.chooseFile.click()">选择图片</el-button>
                <span></span>
                <el-button type="success" @click="cropperAvatar">裁剪上传</el-button>
            </div>
        </el-form-item>
        <el-form-item>
            <el-button type="primary" @click="saveData">保存数据</el-button>
            <el-button type="success" @click="resetForm">重置表单</el-button>
        </el-form-item>
    </el-form>
</template>
<script>
import { formRegExp, regConstant } from "@/utils/formRegExp";
import 'vue-cropper/dist/index.css'
import { VueCropper } from "vue-cropper";
import API from "@/API";
import { ElMessage } from "element-plus";
export default {
    name: "AddUserInfo",
    emits: ["close-dialog"],
    data() {
        return {
            option: {
                img: 'https://avatars2.githubusercontent.com/u/15681693?s=460&v=4',
                size: 1,
                full: false,
                outputType: 'png',
                canMove: true,
                fixedBox: false,
                original: false,
                canMoveBox: true,
                autoCrop: true,
                // 只有自动截图开启 宽度高度才生效
                autoCropWidth: 750,
                autoCropHeight: 340,
                centerBox: true,
                high: true,
                max: 99999,
            },
            formData: {
                account: "",
                password: "",
                confirmPassword: "",
                nick_name: "",
                telephone: "",
                email: "",
                avatar: "/public/01.jpg"
            },
            formRule: {
                account: [
                    { required: true, message: '请输入账号', trigger: 'blur' },
                ],
                password: [
                    {
                        required: true, message: '请输入密码', trigger: 'blur',
                    },
                ],
                confirmPassword: [
                    {
                        required: true, message: '请再次输入密码', trigger: 'blur',
                    },
                    {
                        validate: this.checkConfirmPassword, trigger: "blur"
                    }
                ],
                nick_name: [
                    {
                        required: true, message: '请输入昵称', trigger: 'blur',
                    },
                ],
                telephone: [
                    {
                        required: true, message: '请输入手机号', trigger: 'blur',
                    },
                    {
                        validator: formRegExp(regConstant.phone), trigger: "blur"
                    }
                ],

                email: [
                    {
                        required: true, message: '请输入邮箱', trigger: 'blur',
                    },
                    {
                        validator: formRegExp(regConstant.email), trigger: "blur"
                    }
                ],

            },
            isUploadAvatar: false,
            isSubmitForm: false
        }
    },
    methods: {
        // 确认密码的验证
        checkConfirmPassword(rules, value, callback) {
            if (value === "") {
                callback(new Error("请再次输入密码"));
            }
            else if (value != this.formData.password) {
                callback(new Error('两次密码不一致'));
            }
            else {
                callback();
            }
        },
        saveData() {
            // 获取表单dom元素，验证表单
            this.$refs.form.validate(valid => {
                if (valid) {
                    // 验证成功
                    this.addUserInfo();
                }
                else {

                }
            })
        },
        // 上传数据
        addUserInfo() {
            this.isSubmitForm = true;
            API.userInfo.add(this.formData)
                .then(result => {
                    ElMessage.success('添加成功');
                    // 新增成功之后 关闭模态框
                    this.$emit("close-dialog")
                }).finally(() => {
                    this.isSubmitForm = false;
                })
        },
        // 重置表单
        resetForm() {
            this.$refs.form.resetFiedls();
        },
        // 图片上传
        changeFile(event) {
            let file = event.currentTarget.files[0];
            if (file) {
                if (/^image/.test(file.type)) {
                    this.option.img = URL.createObjectURL(file);
                }
            }
        },
        // 裁剪图片
        cropperAvatar() {
            // 获取裁剪的图片
            this.$refs.cropper.getCropData(data => {
                this.isUploadAvatar = true;
                // 上传图片
                API.userInfo.uploadUserAvatar(data)
                    .then(result => {
                        this.formData.avatar = result.data
                        ElMessage.success('头像上传成功');
                    }).finally(() => {
                        this.isUploadAvatar = false;
                    })
            })
        },
    },
    components: {
        VueCropper
    }
}
</script>
<style></style>