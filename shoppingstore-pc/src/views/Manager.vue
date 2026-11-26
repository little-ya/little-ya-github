<!--
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2023-11-18 10:58:03
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2024-01-23 17:55:27
 * @FilePath: \shoppingstore-pc\src\views\Manager.vue
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
-->
<template>
    <el-container class="w-full h-full">
        <el-aside class=" bg-[#e8a5a5]" :style="{ width: isCollapseMenu ? 'unset' : '200px' }">
            <left-menu></left-menu>
        </el-aside>
        <el-container>
            <el-header height="50px" class="border-b border-solid flex flex-row items-center border-gray-200">
                <el-icon class="cursor-pointer hover:text-blue-500" @click="toggleCollapseMenu">
                    <Fold />
                </el-icon>
                <div class="flex-1">
                    <!-- 中间部分 -->
                </div>
                <div class="flex flex-row items-center">
                    <el-avatar :size="30" :src="baseURL + avatar"></el-avatar>
                    <el-dropdown trigger="click" class="ml-[10px]" @command="handleCommand">
                        <span class="el-dropdown-link">
                            欢迎登录：{{ nick_name }}
                            <el-icon class="el-icon--right">
                                <arrow-down />
                            </el-icon>
                        </span>
                        <template #dropdown>
                            <el-dropdown-menu>
                                <el-dropdown-item>我的信息</el-dropdown-item>
                                <el-dropdown-item>修改密码</el-dropdown-item>
                                <el-dropdown-item divided command="loginOut">退出登录</el-dropdown-item>
                            </el-dropdown-menu>
                        </template>
                    </el-dropdown>
                </div>
            </el-header>
            <el-main class="bg-[#f5f7f9]" style="padding: 8px;">
                <router-view></router-view>
            </el-main>
        </el-container>
    </el-container>
</template>
<script>
import LeftMenu from "@/components/left-menu.vue"
import { mapState, mapGetters, mapActions } from "vuex";
import { ElMessageBox } from 'element-plus';
export default {
    name: "manager",
    computed: {
        ...mapGetters(["avatar", "nick_name", "isCollapseMenu"])
    },
    methods: {
        //看这里
        // ...mapActions["loginOut"],
        ...mapActions(["loginOut", "toggleCollapseMenu"]),
        handleCommand(command) {
            if (command === "loginOut") {
                ElMessageBox.confirm("确定要退出登录吗？", "提示", {
                    confirmButtonText: "确定",
                    cancelButtonText: "取消",
                    type: "warning"
                }).then(() => {
                    this.loginOut();
                    this.$router.replace({
                        name: "login"
                    })
                }).catch(() => {

                });
            }
        }


    },
    components: {
        LeftMenu
    }
}
</script>
<style scoped></style>