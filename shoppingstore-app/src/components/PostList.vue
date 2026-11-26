<template>
    <div class="bg-[#f4f4f4] h-full overflow-auto">
        <PullRefresh v-model="refreshing" @refresh="onRefresh" class="h-full overflow-auto" ref="currentList">
            <List v-model="isLoading"
                :finished="resultData.pageCount <= pageIndex"
                finished-text="没有更多数据了"
                @load="loadNextPage"
                class="bg-[#f4f4f4] h-full">
                <post-item v-for="item in resultData.listData" :key="item.id" :item="item"></post-item>
                <Empty description="暂无帖子，快来发帖吧" v-if="resultData.listData.length === 0" />
            </List>
        </PullRefresh>
    </div>
</template>
<script setup>
import { defineProps, onActivated, onMounted } from 'vue';
import { ref, reactive } from "vue";
import { Empty, List, PullRefresh } from "vant";
import API from '@/API';
import PostItem from './PostItem.vue';
import debounce from "@/utils/debounce";
const props = defineProps({
    categoryId: {
        type: Number,
        required: true,
    }
})
const resultData = reactive({
    listData: [],
    totalCount: 0,
    pageCount: 0,
})
const isLoading = ref(true);
const pageIndex = ref(1);
const queryData = () => {
    return API.postInfo.getListByPageForCategory({ category_id: props.categoryId, pageIndex: pageIndex.value })
        .then(result => {
            resultData.listData = result.data.listData;
            resultData.totalCount = result.data.totalCount;
            resultData.pageCount = result.data.pageCount;
            pageIndex.value = result.data.pageIndex;
            // console.log(result.data)
            return Promise.resolve();
        }).finally(() => {
            isLoading.value = false;
        })
}
queryData();


/**
 * 加载下一页
 */
const loadNextPage = () => {
    API.postInfo.getListByPageForCategory({ category_id: props.categoryId, pageIndex: pageIndex.value + 1 })
        .then(result => {
            resultData.listData.push(...result.data.listData);
            resultData.pageCount = result.data.pageCount;
            resultData.totalCount = result.data.totalCount;
            pageIndex.value = result.data.pageIndex;
        }).finally(() => {
            isLoading.value = false;
        });
}

/**
 * 下拉刷新
 */
const refreshing = ref(false);

const onRefresh = () => {
    pageIndex.value = 1;
    queryData().then(() => {
        refreshing.value = false;
    });
}

const currentList = ref(null);
onActivated(() => {
    currentList.value.$el.scrollTop = scrollTop;
})
let scrollTop = 0;

onMounted(() => {
    currentList.value.$el.addEventListener("scroll", debounce(event => {
        scrollTop = event.target.scrollTop
    }, 200))
})
</script>
<style></style>