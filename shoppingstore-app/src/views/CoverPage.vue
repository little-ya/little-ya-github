<template>
    <page-view>
        <div class=" flex flex-col justify-around items-center h-full">
            <div class="help text-gray-400">帮助</div>
            <div class="flex flex-col items-center">
                <div class="flex flex-col items-center">
                    <div class="text-primaryColor italic font-bold text-[36px]">SHOPPING</div>
                    <div class="text-primaryColor italic font-bold text-[36px]">CENTER</div>
                    <div class="life">描绘我的生活</div>
                </div>
            </div>
            <div class="flex flex-col items-center">
                <Button class="bg-primaryColor rounded-[25px] text-[white] w-[240px]"
                    @click="passwordLogin">密码登录</Button>
                <Button class="bg-gray-200 rounded-[25px] text-[black] w-[240px] mt-[10px]">微信登录</Button>
                <div class="mt-[10px]">其他方式登录
                    <Icon name="arrow" />
                </div>
            </div>
        </div>
    </page-view>
</template>

<script setup>
import { Button, Icon } from 'vant';
import { useRouter } from 'vue-router';
const router = useRouter();


const passwordLogin = () => {
    router.push({
        name: 'login'
    })
}
</script>
<script>
export default {
    name: "CoverPage"
}
</script>
<style lang="scss" scoped>
.help {
    position: absolute;
    right: 20px;
    top: 10px;
}

.life {
    letter-spacing: 10px;
}
</style>