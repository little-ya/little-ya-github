<template>
    <div class="flex items-center">
        <div class="w-[200px]">{{ item.product_name }}</div>
        <div class="flex mt-[20px] flex-1 overflow-auto">
            <img style="width: 200px; height: 200px"
                fit="cover" v-for="(itemImg, indexImg) in item.photoList" :key="indexImg"
                :src="baseURL + itemImg.img_url" alt="" />
        </div>
    </div>
</template>

<script>
export default {
    name: "PhotoItem",
    props: ["item"]
}
</script>

<style scoped></style>